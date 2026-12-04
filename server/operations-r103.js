import crypto from 'node:crypto';
import {refundPlan,postRefund} from './operations-r105.js';
import {q,one,fail,integer,validDate,openPeriod,fingerprint,balanced,line,rounded} from './business-core.js';
const rows=async(tx,s)=>(await tx.execute(s)).rows;
const num=x=>integer(Number(x));
const uid=()=>crypto.randomUUID();
export async function creditDetail(db,cid,id){
 const doc=await one(db,q('SELECT d.id,d.kind,d.ref,d.date,d.total,d.paid,c.date cancelled_at FROM biz_docs d LEFT JOIN biz_cancellations c ON c.company_id=d.company_id AND c.doc_id=d.id WHERE d.company_id=? AND d.id=?',cid,id));
 if(!doc)throw fail('Documento no disponible.',404);
 const lines=await rows(db,q(`SELECT l.n,l.qty,l.net,l.tax,l.cost,i.name,i.sku,i.kind,coalesce((SELECT sum(n.qty) FROM biz_credit_notes n WHERE n.company_id=l.company_id AND n.doc_id=l.doc_id AND n.line_n=l.n),0) returned FROM biz_doc_lines l JOIN biz_items i ON i.company_id=l.company_id AND i.id=l.item_id WHERE l.company_id=? AND l.doc_id=? ORDER BY l.n`,cid,id));
 const notes=await rows(db,q('SELECT id,line_n,date,qty,net,tax,cost,reason FROM biz_credit_notes WHERE company_id=? AND doc_id=? ORDER BY created_at,id LIMIT 101',cid,id));
 const totals=await rows(db,q('SELECT line_n,sum(qty) qty,sum(net) net,sum(tax) tax FROM biz_credit_notes WHERE company_id=? AND doc_id=? GROUP BY line_n',cid,id));const refunds=await rows(db,q('SELECT id,date,amount,reference FROM biz_refunds WHERE company_id=? AND doc_id=? ORDER BY date,id LIMIT 101',cid,id));return {doc,lines,notes:notes.slice(0,100),more:notes.length>100,totals,refunds:refunds.slice(0,100),moreRefunds:refunds.length>100};
}
// Write transaction required. Same-day, unpaid documents; one line per internal note.
export async function creditNote(tx,u,b,today){
 if(!validDate(b.date)||!validDate(today)||b.date!==today)throw fail('Usa la fecha actual.',400);
 const qty=integer(b.qty,1,1e6),n=integer(b.lineN,1,100),reason=typeof b.reason==='string'?b.reason.trim():'';
 if(!reason||reason.length>200)throw fail('Completa el motivo.',400);
 const hash=fingerprint({docId:b.docId,requestId:b.requestId,date:b.date,lineN:n,qty,reason,...(b.refundMode?{refundMode:true,expectedRefund:b.expectedRefund,refundReference:b.refundReference||''}:{})});
 const retry=await one(tx,q('SELECT request_hash,journal_id,net,tax FROM biz_credit_notes WHERE company_id=? AND id=?',u.cid,b.requestId));
 if(retry){if(retry.request_hash!==hash)throw fail('Identificador reutilizado.');const refund=await one(tx,q('SELECT amount FROM biz_refunds WHERE company_id=? AND id=?',u.cid,b.requestId));return {id:b.requestId,journalId:retry.journal_id,total:num(retry.net)+num(retry.tax),refund:Number(refund?.amount||0),duplicate:true};}
 const d=await one(tx,q('SELECT * FROM biz_docs WHERE company_id=? AND id=?',u.cid,b.docId));if(!d)throw fail('Documento no disponible.',404);
 if(d.date!==today)throw fail('Esta edición solo permite devoluciones en la fecha original.',400);
 if(await one(tx,q('SELECT doc_id FROM biz_cancellations WHERE company_id=? AND doc_id=?',u.cid,d.id)))throw fail('Documento anulado.');
 if(!b.refundMode&&(num(d.paid)!==0||await one(tx,q('SELECT id FROM biz_payments WHERE company_id=? AND doc_id=? LIMIT 1',u.cid,d.id))))throw fail('Documento con pagos o cobros; requiere reembolso.');
 await openPeriod(tx,u.cid,b.date);
 const l=await one(tx,q('SELECT l.*,i.kind FROM biz_doc_lines l JOIN biz_items i ON i.company_id=l.company_id AND i.id=l.item_id WHERE l.company_id=? AND l.doc_id=? AND l.n=?',u.cid,d.id,n));if(!l)throw fail('Línea no disponible.',404);
 const prev=await one(tx,q('SELECT coalesce(sum(qty),0) qty,coalesce(sum(net),0) net,coalesce(sum(tax),0) tax,coalesce(sum(cost),0) cost FROM biz_credit_notes WHERE company_id=? AND doc_id=? AND line_n=?',u.cid,d.id,n));
 const originalQty=num(l.qty),nextQty=num(prev.qty)+qty;if(nextQty>originalQty)throw fail('Cantidad superior a la disponible para devolución.');
 // Cumulative allocation ensures the last return clears the exact original cents.
 const part=k=>integer(rounded(BigInt(num(l[k]))*BigInt(nextQty),originalQty)-num(prev[k]));
 const net=part('net'),tax=part('tax'),cost=part('cost'),total=integer(net+tax,1);
 const effective=await one(tx,q('SELECT total,paid FROM biz_net_docs WHERE company_id=? AND id=?',u.cid,d.id));if(!effective||total>num(effective.total))throw fail('Importe excede el saldo.');const plan=await refundPlan(tx,u,b,d,total,effective);
 let change=null;
 if(l.kind==='stock'){
  if(await one(tx,q('SELECT item_id FROM biz_item_settings WHERE company_id=? AND item_id=? AND active=0',u.cid,l.item_id)))throw fail('Reactiva el artículo primero.');
  if(await one(tx,q('SELECT id FROM biz_stock_moves WHERE company_id=? AND item_id=? AND date>? LIMIT 1',u.cid,l.item_id,b.date)))throw fail('Existen movimientos posteriores.');
  if(await one(tx,q('SELECT id FROM biz_warehouse_transfers WHERE company_id=? AND item_id=? AND date>? LIMIT 1',u.cid,l.item_id,b.date)))throw fail('Existen transferencias posteriores.');
  if(d.kind==='purchase'&&await one(tx,q(`SELECT m.id FROM biz_stock_moves m WHERE m.company_id=? AND m.item_id=? AND m.date=? AND m.journal_id<>? AND NOT EXISTS(SELECT 1 FROM biz_credit_notes c WHERE c.company_id=m.company_id AND c.doc_id=? AND c.journal_id=m.journal_id) LIMIT 1`,u.cid,l.item_id,b.date,d.journal_id,d.id)))throw fail('Compra con otros movimientos del día; costo ambiguo.');
  const stock=await one(tx,q('SELECT qty,value FROM biz_stock WHERE company_id=? AND item_id=?',u.cid,l.item_id));if(!stock)throw fail('Existencias no disponibles.');
  const allocated=num((await one(tx,q('SELECT coalesce(sum(qty),0) qty FROM biz_warehouse_stock WHERE company_id=? AND item_id=?',u.cid,l.item_id))).qty);
  const sign=d.kind==='sale'?1:-1,deltaQty=sign*qty,deltaValue=sign*cost,newQty=num(stock.qty)+deltaQty,newValue=num(stock.value)+deltaValue;
  if(allocated>num(stock.qty)||newQty<allocated||newValue<0||(newQty===0&&newValue!==0))throw fail('Existencias o valoración inconsistentes; revisa Principal.');integer(newQty);integer(newValue);change={deltaQty,deltaValue,newQty,newValue};
 }
 const lines=(d.kind==='sale'?[line('701',net),line('4012',tax),line('121',0,total),line('201',cost),line('691',0,cost)]:[line('421',total),line('201',0,cost),line('631',0,net-cost),line('4011',0,tax)]).filter(x=>x.debit||x.credit);balanced(lines);
 const jid=uid();await tx.execute(q('INSERT INTO biz_journals(company_id,id,date,memo,source,ref,request_hash,created_by) VALUES(?,?,?,?,?,?,?,?)',u.cid,jid,b.date,'Nota de crédito interna · '+d.ref+' · '+reason,'credit_note',b.requestId,hash,u.uid));
 for(const [i,x] of lines.entries())await tx.execute(q('INSERT INTO biz_lines(company_id,journal_id,n,account,debit,credit) VALUES(?,?,?,?,?,?)',u.cid,jid,i+1,x.account,x.debit,x.credit));
 if(change){await tx.execute(q('UPDATE biz_stock SET qty=?,value=? WHERE company_id=? AND item_id=?',change.newQty,change.newValue,u.cid,l.item_id));await tx.execute(q('INSERT INTO biz_stock_moves(company_id,id,item_id,journal_id,date,qty,value,balance_qty,balance_value) VALUES(?,?,?,?,?,?,?,?,?)',u.cid,uid(),l.item_id,jid,b.date,change.deltaQty,change.deltaValue,change.newQty,change.newValue));}
 await tx.execute(q('INSERT INTO biz_credit_notes(company_id,id,doc_id,line_n,journal_id,date,qty,net,tax,cost,reason,request_hash,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',u.cid,b.requestId,d.id,n,jid,b.date,qty,net,tax,cost,reason,hash,u.uid));
 await postRefund(tx,u,b,d,plan,hash);
 await tx.execute(q('INSERT INTO audit(company_id,user_id,action,entity,payload) VALUES(?,?,?,?,?)',u.cid,u.uid,'credit_note','business_erp',JSON.stringify({id:b.requestId,docId:d.id,total})));return {id:b.requestId,journalId:jid,total,refund:plan.amount};
}
