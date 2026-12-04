import crypto from 'node:crypto';
import {q,one,fail,integer,openPeriod,document,fingerprint} from './business-core.js';
import {transferStock} from './operations-r10.js';
// Called exclusively inside a write transaction. Secondary dispatch is a recorded
// transfer to Principal immediately consumed by the normal commercial posting.
export async function warehouseSale(tx,u,b,today){
 if(b.kind!=='sale'||b.date!==today||b.warehouseId==='main')throw fail('Venta de almacén secundario: usa la fecha de hoy.',400);
 const old=await one(tx,q("SELECT j.request_hash,d.id,d.total,j.id journalId FROM biz_journals j JOIN biz_docs d ON d.company_id=j.company_id AND d.journal_id=j.id WHERE j.company_id=? AND j.source='sale' AND j.ref=?",u.cid,b.requestId));
 if(old){if(old.request_hash!==fingerprint(b))throw fail('Identificador reutilizado.');return {id:old.id,journalId:old.journalId,total:old.total,duplicate:true};}
 await openPeriod(tx,u.cid,b.date);
 if(!await one(tx,q('SELECT id FROM biz_warehouses WHERE company_id=? AND id=?',u.cid,b.warehouseId)))throw fail('Almacén no disponible.',404);
 const amounts=new Map();for(const l of b.lines){const item=await one(tx,q('SELECT kind FROM biz_items WHERE company_id=? AND id=?',u.cid,l.itemId));if(!item)throw fail('Artículo no disponible.',404);if(item.kind==='stock')amounts.set(l.itemId,integer((amounts.get(l.itemId)||0)+integer(l.qty,1,1e6),1,1e6));}
 if(!amounts.size)throw fail('Selecciona Principal para una venta solo de servicios.',400);
 for(const [itemId,qty] of amounts){const latest=await one(tx,q('SELECT max(date) date FROM biz_warehouse_transfers WHERE company_id=? AND item_id=?',u.cid,itemId));if(latest?.date>today)throw fail('Transferencia de fecha posterior.');await transferStock(tx,u,{requestId:crypto.randomUUID(),itemId,sourceId:b.warehouseId,targetId:'main',qty,date:b.date,reason:'Despacho venta '+b.ref+' · '+b.requestId},today);}
 const result=await document(tx,u,b);await tx.execute(q('INSERT INTO audit(company_id,user_id,action,entity,payload) VALUES(?,?,?,?,?)',u.cid,u.uid,'warehouse_sale','business_erp',JSON.stringify({id:result.id,warehouseId:b.warehouseId,requestId:b.requestId})));return result;
}
// Read-only: net sales excluding cancellations and internal credit notes. Current
// stock is explicitly independent of selected commercial period. All values cents.
export async function inventoryInsight(db,cid,{from,to,query='',state='all',page=1}){
 const cte=`WITH credit AS (SELECT company_id,doc_id,line_n,sum(qty) qty,sum(net) net,sum(cost) cost FROM biz_credit_notes WHERE company_id=? GROUP BY company_id,doc_id,line_n), sales AS (SELECT l.item_id,sum(l.qty-coalesce(c.qty,0)) sold,sum(l.net-coalesce(c.net,0)) revenue,sum(l.cost-coalesce(c.cost,0)) cost FROM biz_docs d JOIN biz_doc_lines l ON l.company_id=d.company_id AND l.doc_id=d.id LEFT JOIN credit c ON c.company_id=l.company_id AND c.doc_id=l.doc_id AND c.line_n=l.n WHERE d.company_id=? AND d.kind='sale' AND d.date BETWEEN ? AND ? AND NOT EXISTS(SELECT 1 FROM biz_cancellations x WHERE x.company_id=d.company_id AND x.doc_id=d.id) GROUP BY l.item_id), alloc AS (SELECT item_id,sum(qty) qty FROM biz_warehouse_stock WHERE company_id=? GROUP BY item_id), base AS (SELECT i.id,i.sku,i.name,coalesce(s.qty,0) qty,coalesce(s.value,0) value,coalesce(a.qty,0) secondary,coalesce(s.qty,0)-coalesce(a.qty,0) main,coalesce(m.min_stock,5) minimum,coalesce(v.sold,0) sold,coalesce(v.revenue,0) revenue,coalesce(v.cost,0) cost FROM biz_items i LEFT JOIN biz_stock s ON s.company_id=i.company_id AND s.item_id=i.id LEFT JOIN alloc a ON a.item_id=i.id LEFT JOIN sales v ON v.item_id=i.id LEFT JOIN biz_item_settings m ON m.company_id=i.company_id AND m.item_id=i.id WHERE i.company_id=? AND i.kind='stock' AND coalesce(m.active,1)=1 AND (instr(lower(i.sku),lower(?))>0 OR instr(lower(i.name),lower(?))>0)), filtered AS (SELECT * FROM base WHERE (?='all' OR (?='low' AND qty<=minimum) OR (?='zero' AND qty=0) OR (?='idle' AND sold=0 AND qty>0)))`;
 const args=[cid,cid,from,to,cid,cid,query,query,state,state,state,state];
 const [sum,items]=await db.batch([q(cte+' SELECT count(*) items,coalesce(sum(value),0) value,coalesce(sum(case when qty<=minimum then 1 else 0 end),0) low,coalesce(sum(case when qty=0 then 1 else 0 end),0) zero,coalesce(sum(case when sold=0 and qty>0 then 1 else 0 end),0) idle,coalesce(sum(revenue),0) revenue,coalesce(sum(cost),0) cost,coalesce(sum(case when main<0 then 1 else 0 end),0) inconsistent FROM filtered',...args),q(cte+' SELECT * FROM filtered ORDER BY sku,id LIMIT 50 OFFSET ?',...args,(page-1)*50)],'read');
 return {from,to,page,summary:sum.rows[0],rows:items.rows};
}
