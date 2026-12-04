import {q,one,fail,integer,balanced,line} from './business-core.js';
import crypto from 'node:crypto';
// Only called inside the caller's write transaction. Paid is net of actual recorded refunds.
export async function refundPlan(tx,u,b,d,total,effective){
 const paid=integer(Number(d.paid));const outstanding=integer(Number(effective.total)-paid);
 const amount=Math.max(0,total-outstanding);
 if(!b.refundMode){if(amount)throw fail('Importe excede el saldo.');return {amount:0};}
 const payments=await one(tx,q('SELECT coalesce(sum(amount),0) amount,max(date) latest FROM biz_payments WHERE company_id=? AND doc_id=?',u.cid,d.id));
 const refunds=await one(tx,q('SELECT coalesce(sum(amount),0) amount,max(date) latest FROM biz_refunds WHERE company_id=? AND doc_id=?',u.cid,d.id));
 if(Number(payments.amount)-Number(refunds.amount)!==paid||payments.latest>b.date||refunds.latest>b.date)throw fail('Historial de pagos y reembolsos inconsistente.');
 if(b.expectedRefund!==amount)throw fail('El importe del reembolso cambió. Actualiza el documento.');
 const reference=String(b.refundReference||'').trim();
 if(amount&&(!reference||reference.length>200))throw fail('Registra la referencia de la devolución de dinero ya realizada.',400);
 if(!amount&&reference)throw fail('No corresponde registrar un reembolso de efectivo.',400);
 if(amount&&d.kind==='sale'){
  const cash=await one(tx,q("SELECT coalesce(sum(l.debit-l.credit),0) amount FROM biz_lines l JOIN biz_journals j ON j.company_id=l.company_id AND j.id=l.journal_id WHERE l.company_id=? AND l.account='101' AND j.date<=?",u.cid,b.date));
  if(Number(cash.amount)<amount)throw fail('Caja y bancos contable insuficiente para registrar el reembolso.');
 }
 return {amount,reference};
}
export async function postRefund(tx,u,b,d,plan,hash){
 if(!plan.amount)return;const a=plan.amount,jid=crypto.randomUUID();
 const lines=d.kind==='sale'?[line('121',a),line('101',0,a)]:[line('101',a),line('421',0,a)];balanced(lines);
 await tx.execute(q('INSERT INTO biz_journals(company_id,id,date,memo,source,ref,request_hash,created_by) VALUES(?,?,?,?,?,?,?,?)',u.cid,jid,b.date,'Reembolso registrado · '+d.ref,'credit_refund',b.requestId,hash,u.uid));
 for(const [i,x] of lines.entries())await tx.execute(q('INSERT INTO biz_lines(company_id,journal_id,n,account,debit,credit) VALUES(?,?,?,?,?,?)',u.cid,jid,i+1,x.account,x.debit,x.credit));
 await tx.execute(q('INSERT INTO biz_refunds(company_id,id,doc_id,journal_id,date,amount,reference,created_by) VALUES(?,?,?,?,?,?,?,?)',u.cid,b.requestId,d.id,jid,b.date,a,plan.reference,u.uid));
 await tx.execute(q('UPDATE biz_docs SET paid=paid-? WHERE company_id=? AND id=?',a,u.cid,d.id));
 await tx.execute(q('INSERT INTO audit(company_id,user_id,action,entity,payload) VALUES(?,?,?,?,?)',u.cid,u.uid,'credit_refund','business_erp',JSON.stringify({id:b.requestId,docId:d.id,amount:a})));
}
// Aggregation uses original document dates (R10.3 credits are same-day), excluding cancellations.
export async function profitability(db,cid,b){
 const by={customer:['p.id','p.name'],product:['i.id','i.sku || \' · \' || i.name'],service:['i.id','i.sku || \' · \' || i.name']}[b.group];if(!by)throw fail('Agrupación inválida.',400);
 const filter=b.group==='product'?"AND i.kind='stock'":b.group==='service'?"AND i.kind='service'":'';
 const sql=`WITH credit AS (SELECT doc_id,line_n,sum(qty) qty,sum(net) net,sum(cost) cost FROM biz_credit_notes WHERE company_id=? GROUP BY doc_id,line_n), grouped AS (SELECT ${by[0]} id,${by[1]} name,count(DISTINCT d.id) documents,sum(l.qty-coalesce(c.qty,0)) units,sum(l.net-coalesce(c.net,0)) revenue,sum(CASE WHEN i.kind='stock' THEN l.cost-coalesce(c.cost,0) ELSE 0 END) cost FROM biz_docs d JOIN biz_doc_lines l ON l.company_id=d.company_id AND l.doc_id=d.id JOIN biz_partners p ON p.company_id=d.company_id AND p.id=d.partner_id JOIN biz_items i ON i.company_id=l.company_id AND i.id=l.item_id LEFT JOIN credit c ON c.doc_id=d.id AND c.line_n=l.n WHERE d.company_id=? AND d.kind='sale' AND d.date BETWEEN ? AND ? AND NOT EXISTS(SELECT 1 FROM biz_cancellations x WHERE x.company_id=d.company_id AND x.doc_id=d.id) ${filter} GROUP BY ${by[0]},${by[1]}) SELECT * FROM grouped WHERE instr(lower(name),lower(?))>0 ORDER BY revenue DESC,id LIMIT 1001`;
 const rows=(await db.execute(q(sql,cid,cid,b.from,b.to,b.query||''))).rows;if(rows.length>1000)throw fail('Más de 1000 resultados. Reduce el periodo o filtra por nombre.',422);
 const data=rows.map(x=>({id:x.id,name:x.name,documents:Number(x.documents),units:Number(x.units),revenue:Number(x.revenue),cost:Number(x.cost)}));
 for(const x of data){if(![x.documents,x.units,x.revenue,x.cost].every(Number.isSafeInteger))throw fail('Importes fuera de rango seguro.');x.margin=x.revenue-x.cost;}
 const total=data.reduce((a,x)=>({revenue:a.revenue+x.revenue,cost:a.cost+x.cost,margin:a.margin+x.margin}),{revenue:0,cost:0,margin:0});if(!Object.values(total).every(Number.isSafeInteger))throw fail('Importes fuera de rango seguro.');
 const company=await one(db,q('SELECT name FROM companies WHERE id=?',cid));const brand=await one(db,q('SELECT palette FROM enterprise_branding WHERE company_id=?',cid));return {...b,company:company.name,palette:brand?.palette||'ocean',rows:data,total};
}
export async function businessHealth(db,cid){
 const checks=[['Documentos','SELECT count(*) n FROM biz_docs WHERE company_id=?'],['Notas internas','SELECT count(*) n FROM biz_credit_notes WHERE company_id=?'],['Reembolsos','SELECT count(*) n FROM biz_refunds WHERE company_id=?'],['Asientos descuadrados',`SELECT count(*) n FROM (SELECT j.id FROM biz_journals j LEFT JOIN biz_lines l ON l.company_id=j.company_id AND l.journal_id=j.id WHERE j.company_id=? GROUP BY j.id HAVING count(l.n)<2 OR sum(l.debit)<>sum(l.credit))`],['Documentos con pagos inconsistentes',`SELECT count(*) n FROM biz_docs d WHERE d.company_id=? AND d.paid<>coalesce((SELECT sum(p.amount) FROM biz_payments p WHERE p.company_id=d.company_id AND p.doc_id=d.id),0)+(-coalesce((SELECT sum(r.amount) FROM biz_refunds r WHERE r.company_id=d.company_id AND r.doc_id=d.id),0))`],['Stock asignado en exceso',`SELECT count(*) n FROM (SELECT a.item_id,sum(a.qty) qty FROM biz_warehouse_stock a WHERE a.company_id=? GROUP BY a.item_id HAVING sum(a.qty)>coalesce((SELECT s.qty FROM biz_stock s WHERE s.company_id=a.company_id AND s.item_id=a.item_id),0))`]];
 const out=[];for(const [name,sql] of checks)out.push({name,value:Number((await one(db,q(sql,cid))).n)});return out;
}
