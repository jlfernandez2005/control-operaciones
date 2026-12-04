import crypto from 'node:crypto';
import {q,one,fail,integer,validDate,openPeriod,fingerprint,balanced,line} from './business-core.js';
const rows=async(tx,s)=>(await tx.execute(s)).rows;
const uid=()=>crypto.randomUUID();
const num=v=>integer(Number(v));
const reasonText=(v,max=500)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>max)throw fail('Completa el motivo o detalle.',400);return v.trim();};
async function audit(tx,u,action,entity,id){await tx.execute(q('INSERT INTO audit(company_id,user_id,action,entity,payload) VALUES(?,?,?,?,?)',u.cid,u.uid,action,entity,JSON.stringify({id})));}
// Restricted same-day cancellation. Original document, payment history and journal are immutable.
// The caller MUST use a write transaction. No partial returns or refunds are represented here.
export async function cancelDocument(tx,u,b,today){
 const reason=reasonText(b.reason,200);if(!validDate(today)||!validDate(b.date))throw fail('Fecha inválida.',400);
 const payload={docId:b.docId,requestId:b.requestId,date:b.date,reason},hash=fingerprint(payload);
 const retry=await one(tx,q('SELECT doc_id,journal_id,request_hash FROM biz_cancellations WHERE company_id=? AND request_id=?',u.cid,b.requestId));
 if(retry){if(retry.request_hash!==hash)throw fail('Identificador reutilizado.');return {id:retry.doc_id,journalId:retry.journal_id,duplicate:true};}
 const d=await one(tx,q('SELECT * FROM biz_docs WHERE company_id=? AND id=?',u.cid,b.docId));if(!d)throw fail('Documento no disponible.',404);
 if(await one(tx,q('SELECT doc_id FROM biz_cancellations WHERE company_id=? AND doc_id=?',u.cid,d.id)))throw fail('Documento ya anulado.');
 if(b.date!==today||b.date!==d.date)throw fail('Esta edición solo admite anulaciones en la fecha original (hoy).',400);
 await openPeriod(tx,u.cid,b.date);
 if(Number(d.paid)!==0||await one(tx,q('SELECT id FROM biz_payments WHERE company_id=? AND doc_id=? LIMIT 1',u.cid,d.id)))throw fail('El documento tiene cobros o pagos. Requiere flujo de devolución de dinero.');
 if(await one(tx,q('SELECT id FROM biz_credit_notes WHERE company_id=? AND doc_id=? LIMIT 1',u.cid,d.id)))throw fail('Documento con notas de crédito; no se admite anulación total.');
 const original=await one(tx,q('SELECT source,date FROM biz_journals WHERE company_id=? AND id=?',u.cid,d.journal_id));if(original?.source!==d.kind||original.date!==d.date)throw fail('Asiento original no reconocido.');
 const lines=(await rows(tx,q('SELECT account,debit,credit FROM biz_lines WHERE company_id=? AND journal_id=? ORDER BY n',u.cid,d.journal_id))).map(l=>line(l.account,num(l.credit),num(l.debit)));balanced(lines);
 const moves=await rows(tx,q('SELECT item_id,SUM(qty) qty,SUM(value) value FROM biz_stock_moves WHERE company_id=? AND journal_id=? GROUP BY item_id',u.cid,d.journal_id));
 const changes=[];for(const m of moves){
  const stock=await one(tx,q('SELECT qty,value FROM biz_stock WHERE company_id=? AND item_id=?',u.cid,m.item_id));if(!stock)throw fail('Inventario original no disponible.');
  if(await one(tx,q('SELECT id FROM biz_stock_moves WHERE company_id=? AND item_id=? AND date>? LIMIT 1',u.cid,m.item_id,b.date)))throw fail('Existen movimientos posteriores de inventario.');
  // Purchase cost cannot be removed after another same-day movement may have consumed it.
  if(d.kind==='purchase'&&await one(tx,q('SELECT id FROM biz_stock_moves WHERE company_id=? AND item_id=? AND date=? AND journal_id<>? LIMIT 1',u.cid,m.item_id,b.date,d.journal_id)))throw fail('Compra con otros movimientos del artículo en la misma fecha. Requiere revisión de costos.');
  const deltaQty=-Number(m.qty),deltaValue=-Number(m.value);if(!Number.isSafeInteger(deltaQty)||!Number.isSafeInteger(deltaValue)||!deltaQty||(d.kind==='sale'?deltaQty<0||deltaValue<0:deltaQty>0||deltaValue>0))throw fail('Movimiento de inventario inconsistente.');
  const qty=Number(stock.qty)+deltaQty,value=Number(stock.value)+deltaValue;
  const allocated=Number((await one(tx,q('SELECT coalesce(sum(qty),0) qty FROM biz_warehouse_stock WHERE company_id=? AND item_id=?',u.cid,m.item_id))).qty);if(qty<allocated)throw fail('Transfiere unidades a Principal antes de anular la compra.');
  if(qty<0||value<0||qty===0&&value!==0)throw fail('La reversión produciría existencias o valoración inconsistentes.');integer(qty);integer(value);
  // Archived stock items must be reactivated before a sale return reintroduces physical stock.
  if(qty>0&&await one(tx,q('SELECT item_id FROM biz_item_settings WHERE company_id=? AND item_id=? AND active=0',u.cid,m.item_id)))throw fail('Reactiva el artículo antes de anular la venta.');
  changes.push({item:m.item_id,deltaQty,deltaValue,qty,value});
 }
 const jid=uid();await tx.execute(q('INSERT INTO biz_journals(company_id,id,date,memo,source,ref,request_hash,created_by) VALUES(?,?,?,?,?,?,?,?)',u.cid,jid,b.date,'Anulación interna · '+d.ref+' · '+reason,'cancel_document',b.requestId,hash,u.uid));
 for(const [i,l] of lines.entries())await tx.execute(q('INSERT INTO biz_lines(company_id,journal_id,n,account,debit,credit) VALUES(?,?,?,?,?,?)',u.cid,jid,i+1,l.account,l.debit,l.credit));
 for(const m of changes){await tx.execute(q('UPDATE biz_stock SET qty=?,value=? WHERE company_id=? AND item_id=?',m.qty,m.value,u.cid,m.item));await tx.execute(q('INSERT INTO biz_stock_moves(company_id,id,item_id,journal_id,date,qty,value,balance_qty,balance_value) VALUES(?,?,?,?,?,?,?,?,?)',u.cid,uid(),m.item,jid,b.date,m.deltaQty,m.deltaValue,m.qty,m.value));}
 await tx.execute(q('INSERT INTO biz_cancellations(company_id,doc_id,request_id,request_hash,journal_id,date,reason,created_by) VALUES(?,?,?,?,?,?,?,?)',u.cid,d.id,b.requestId,hash,jid,b.date,reason,u.uid));
 await audit(tx,u,'cancel_document','business_erp',d.id);return {id:d.id,journalId:jid};
}
export async function activities(db,cid,id,page=1){
 if(!await one(db,q('SELECT id FROM biz_opportunities WHERE company_id=? AND id=?',cid,id)))throw fail('Oportunidad no disponible.',404);
 const a=await rows(db,q('SELECT id,kind,date,detail,created_at FROM biz_crm_activities WHERE company_id=? AND opportunity_id=? ORDER BY date DESC,created_at DESC,id LIMIT 51 OFFSET ?',cid,id,(page-1)*50));return {rows:a.slice(0,50),more:a.length>50,page};
}
export async function addActivity(tx,u,b){
 if(!validDate(b.date)||!['call','meeting','email','task','note'].includes(b.kind))throw fail('Actividad inválida.',400);const detail=reasonText(b.detail,500);
 if(!await one(tx,q('SELECT id FROM biz_opportunities WHERE company_id=? AND id=?',u.cid,b.opportunityId)))throw fail('Oportunidad no disponible.',404);
 const old=await one(tx,q('SELECT opportunity_id,kind,date,detail FROM biz_crm_activities WHERE company_id=? AND id=?',u.cid,b.requestId));
 if(old){if(old.opportunity_id!==b.opportunityId||old.kind!==b.kind||old.date!==b.date||old.detail!==detail)throw fail('Identificador reutilizado.');return {id:b.requestId,duplicate:true};}
 await tx.execute(q('INSERT INTO biz_crm_activities(company_id,id,opportunity_id,kind,date,detail,created_by) VALUES(?,?,?,?,?,?,?)',u.cid,b.requestId,b.opportunityId,b.kind,b.date,detail,u.uid));await audit(tx,u,'create','biz_crm_activity',b.requestId);return {id:b.requestId};
}
export async function recentDocuments(db,cid,month){
 if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(month))throw fail('Periodo inválido.',400);
 const data=await rows(db,q(`SELECT d.id,d.kind,d.ref,d.date,d.total-coalesce((SELECT sum(n.net+n.tax) FROM biz_credit_notes n WHERE n.company_id=d.company_id AND n.doc_id=d.id),0) total,d.paid,p.name partner,c.date cancelled_at FROM biz_docs d JOIN biz_partners p ON p.company_id=d.company_id AND p.id=d.partner_id LEFT JOIN biz_cancellations c ON c.company_id=d.company_id AND c.doc_id=d.id WHERE d.company_id=? AND substr(d.date,1,7)=? ORDER BY d.date DESC,d.id LIMIT 8`,cid,month));
 return {month,rows:data};
}
export async function createWarehouse(tx,u,b){const name=reasonText(b.name,100);if(name.toLowerCase()==='principal')throw fail('Nombre reservado.',400);const old=await one(tx,q('SELECT name FROM biz_warehouses WHERE company_id=? AND id=?',u.cid,b.requestId));if(old){if(old.name!==name)throw fail('Identificador reutilizado.');return {id:b.requestId,duplicate:true};}await tx.execute(q('INSERT INTO biz_warehouses(company_id,id,name) VALUES(?,?,?)',u.cid,b.requestId,name));await audit(tx,u,'create','biz_warehouse',b.requestId);return {id:b.requestId};}
export async function transferStock(tx,u,b,today){const reason=reasonText(b.reason,200),qty=integer(b.qty,1,1e6);if(!validDate(b.date)||!validDate(today)||b.date!==today||b.sourceId===b.targetId)throw fail('Selecciona dos almacenes distintos y la fecha de hoy.',400);const payload={...b,reason},hash=fingerprint(payload);const old=await one(tx,q('SELECT request_hash FROM biz_warehouse_transfers WHERE company_id=? AND id=?',u.cid,b.requestId));if(old){if(old.request_hash!==hash)throw fail('Identificador reutilizado.');return {id:b.requestId,duplicate:true};}
 const item=await one(tx,q("SELECT i.kind,coalesce(m.active,1) active,coalesce(s.qty,0) qty FROM biz_items i LEFT JOIN biz_item_settings m ON m.company_id=i.company_id AND m.item_id=i.id LEFT JOIN biz_stock s ON s.company_id=i.company_id AND s.item_id=i.id WHERE i.company_id=? AND i.id=?",u.cid,b.itemId));if(!item||item.kind!=='stock'||Number(item.active)!==1)throw fail('Artículo activo de inventario no disponible.',404);
 const last=await one(tx,q('SELECT MAX(date) date FROM biz_stock_moves WHERE company_id=? AND item_id=?',u.cid,b.itemId));if(last?.date&&last.date>b.date)throw fail('El artículo tiene movimientos de fecha posterior.');
 for(const id of [b.sourceId,b.targetId])if(id!=='main'&&!await one(tx,q('SELECT id FROM biz_warehouses WHERE company_id=? AND id=?',u.cid,id)))throw fail('Almacén no disponible.',404);
 const a=await rows(tx,q('SELECT warehouse_id,qty FROM biz_warehouse_stock WHERE company_id=? AND item_id=?',u.cid,b.itemId));const secondary=a.reduce((s,x)=>s+num(x.qty),0),main=num(item.qty)-secondary;if(main<0)throw fail('Distribución de almacenes inconsistente.');const at=id=>id==='main'?main:num(a.find(x=>x.warehouse_id===id)?.qty||0);if(at(b.sourceId)<qty)throw fail('Existencias insuficientes en el almacén de origen.');
 for(const [id,delta] of [[b.sourceId,-qty],[b.targetId,qty]])if(id!=='main')await tx.execute(q('INSERT INTO biz_warehouse_stock(company_id,warehouse_id,item_id,qty) VALUES(?,?,?,?) ON CONFLICT(company_id,warehouse_id,item_id) DO UPDATE SET qty=excluded.qty',u.cid,id,b.itemId,integer(at(id)+delta)));
 await tx.execute(q('INSERT INTO biz_warehouse_transfers(company_id,id,item_id,source_id,target_id,qty,date,reason,request_hash,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)',u.cid,b.requestId,b.itemId,b.sourceId,b.targetId,qty,b.date,reason,hash,u.uid));await audit(tx,u,'transfer','biz_warehouse',b.requestId);return {id:b.requestId};
}
export async function warehouseSnapshot(db,cid,query='',page=1){const args=[cid,query,query];const filter="i.company_id=? AND i.kind='stock' AND coalesce(m.active,1)=1 AND (instr(lower(i.sku),lower(?))>0 OR instr(lower(i.name),lower(?))>0)";const from='FROM biz_items i LEFT JOIN biz_item_settings m ON m.company_id=i.company_id AND m.item_id=i.id';const itemPage=`SELECT i.id ${from} WHERE ${filter} ORDER BY i.sku,i.id LIMIT 25 OFFSET ?`;const result=await db.batch([q('SELECT id,name FROM biz_warehouses WHERE company_id=? ORDER BY name,id',cid),q(`SELECT i.id,i.sku,i.name,coalesce(s.qty,0) qty,coalesce(s.value,0) value FROM biz_items i LEFT JOIN biz_stock s ON s.company_id=i.company_id AND s.item_id=i.id WHERE i.company_id=? AND i.id IN (${itemPage}) ORDER BY i.sku,i.id`,cid,...args,(page-1)*25),q(`SELECT item_id,warehouse_id,qty FROM biz_warehouse_stock WHERE company_id=? AND item_id IN (${itemPage})`,cid,...args,(page-1)*25),q(`SELECT count(*) n ${from} WHERE ${filter}`,...args),q(`SELECT t.id,t.date,t.source_id,t.target_id,t.qty,t.reason,i.sku,i.name FROM biz_warehouse_transfers t JOIN biz_items i ON i.company_id=t.company_id AND i.id=t.item_id WHERE t.company_id=? ORDER BY t.created_at DESC,t.id LIMIT 20`,cid)],'read');const [w,items,alloc,count,history]=result.map(x=>x.rows);return {warehouses:[{id:'main',name:'Principal'},...w],rows:items.map(i=>{const secondary=alloc.filter(x=>x.item_id===i.id),main=num(i.qty)-secondary.reduce((s,x)=>s+num(x.qty),0);if(main<0)throw fail('Distribución de almacenes inconsistente.');return {...i,locations:[{warehouse_id:'main',qty:main},...secondary]};}),total:num(count[0]?.n),page,history};}
