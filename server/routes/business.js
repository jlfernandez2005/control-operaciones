import express from 'express';
import {profitability,businessHealth} from '../operations-r105.js';
import {financeWorker} from '../finance-worker.js';
import {warehouseSale,inventoryInsight} from '../operations-r104.js';
import {creditDetail,creditNote} from '../operations-r103.js';
import {cancelDocument,activities,addActivity,recentDocuments,createWarehouse,transferStock,warehouseSnapshot} from '../operations-r10.js';
import {searchERP,cockpit,ledger} from '../intelligence-r9.js';
import {catalogPage,updateCatalog,crmBoard,saveOpportunity,quoteDetail} from '../operations-r8.js';
import {readWorkspace} from '../workspace-r7.js';
import crypto from 'node:crypto';
import {z} from 'zod';
import {db} from '../db.js';
import {authRequired,roleRequired} from '../auth.js';
import {treasuryPermission} from './erp.js';
import {q,one,seedAccounts,accounts,manual,document,payment,validDate,fail,reverseManual,adjustStock,createQuote,convertQuote} from '../business-core.js';
const r=express.Router();r.use(authRequired,treasuryPermission);const admin=roleRequired('admin');
const str=(n)=>z.string().trim().min(1).max(n),id=z.string().uuid(),date=z.string().refine(validDate),money=z.number().int().min(0).max(1e12),positive=money.min(1),code=z.string().regex(/^\d{2,12}$/),base={requestId:id,date};
const schemas={partner:z.object({name:str(150),taxId:z.string().regex(/^(?:\d{11})?$/),kind:z.enum(['customer','supplier','both'])}),item:z.object({sku:str(60),name:str(150),kind:z.enum(['stock','service']),price:money}),account:z.object({code,name:str(150),class:z.enum(['asset','liability','equity','income','expense'])}),manual:z.object({...base,memo:str(200),lines:z.array(z.object({account:code,debit:money,credit:money})).min(2).max(100)}),document:z.object({...base,kind:z.enum(['sale','purchase']),ref:str(80),partnerId:id,due:date,lines:z.array(z.object({itemId:id,qty:z.number().int().min(1).max(1e6),unitPrice:positive.max(1e9),taxBp:z.number().int().min(0).max(10000)})).min(1).max(100)}),payment:z.object({...base,docId:id,amount:positive})};
function write(schema,fn){return async(req,res)=>{const p=schema.safeParse(req.body);if(!p.success)return res.status(400).json({error:'Revisa los datos del formulario.'});const tx=await db.transaction('write');try{const out=await fn(tx,req.user,p.data);await tx.commit();res.json(out);}catch(e){try{await tx.rollback();}catch{}if(e.status)return res.status(e.status).json({error:e.message});if(/UNIQUE constraint/i.test(String(e.message)))return res.status(409).json({error:'Registro duplicado.'});throw e;}finally{tx.close();}};}
async function audit(tx,u,action,entity,id){await tx.execute(q('INSERT INTO audit(company_id,user_id,action,entity,payload) VALUES(?,?,?,?,?)',u.cid,u.uid,action,entity,JSON.stringify({id})));}
r.post('/partners',write(schemas.partner,async(tx,u,b)=>{const id=crypto.randomUUID();await tx.execute(q('INSERT INTO biz_partners(company_id,id,name,tax_id,kind) VALUES(?,?,?,?,?)',u.cid,id,b.name,b.taxId,b.kind));await audit(tx,u,'create','biz_partner',id);return {id};}));
r.post('/items',write(schemas.item,async(tx,u,b)=>{const id=crypto.randomUUID();await tx.execute(q('INSERT INTO biz_items(company_id,id,sku,name,kind,price) VALUES(?,?,?,?,?,?)',u.cid,id,b.sku.toUpperCase(),b.name,b.kind,b.price));await audit(tx,u,'create','biz_item',id);return {id};}));
r.post('/accounts',admin,write(schemas.account,async(tx,u,b)=>{await seedAccounts(tx,u.cid);await tx.execute(q('INSERT INTO biz_accounts(company_id,code,name,class) VALUES(?,?,?,?)',u.cid,b.code,b.name,b.class));await audit(tx,u,'create','biz_account',b.code);return {code:b.code};}));
r.post('/journal',admin,write(schemas.manual,manual));r.post('/documents',write(schemas.document,document));r.post('/payments',write(schemas.payment,payment));
const rows=async(tx,s)=>(await tx.execute(s)).rows;
r.get('/catalog',async(req,res)=>{const cid=req.user.cid;const [a,p,i]=await db.batch([q('SELECT code,name,class FROM biz_accounts WHERE company_id=? ORDER BY code',cid),q('SELECT p.id,p.name,p.tax_id,p.kind,coalesce(s.active,1) active FROM biz_partners p LEFT JOIN biz_partner_settings s ON s.company_id=p.company_id AND s.partner_id=p.id WHERE p.company_id=? ORDER BY p.name LIMIT 2001',cid),q('SELECT i.id,i.sku,i.name,i.kind,i.price,coalesce(s.qty,0) qty,coalesce(s.value,0) value,coalesce(m.active,1) active FROM biz_items i LEFT JOIN biz_stock s ON i.company_id=s.company_id AND i.id=s.item_id LEFT JOIN biz_item_settings m ON m.company_id=i.company_id AND m.item_id=i.id WHERE i.company_id=? ORDER BY i.sku LIMIT 2001',cid)],'read');const ac=new Map(accounts.map(([code,name,cl])=>[code,{code,name,class:cl}]));for(const x of a.rows)ac.set(x.code,x);res.json({accounts:[...ac.values()].sort((a,b)=>a.code.localeCompare(b.code)),partners:p.rows.slice(0,2000),items:i.rows.slice(0,2000),truncated:p.rows.length>2000||i.rows.length>2000});});
r.get('/dashboard',async(req,res)=>{const cid=req.user.cid,v=z.object({from:date,to:date}).safeParse(req.query);if(!v.success||v.data.from>v.data.to)return res.status(400).json({error:'Periodo inválido.'});const {from,to}=v.data;const [ledger,docs,inv,daily]=await db.batch([q(`SELECT a.code,a.name,a.class,coalesce(sum(CASE WHEN j.date<? THEN l.debit-l.credit ELSE 0 END),0) opening,coalesce(sum(CASE WHEN j.date>=? THEN l.debit ELSE 0 END),0) debit,coalesce(sum(CASE WHEN j.date>=? THEN l.credit ELSE 0 END),0) credit FROM biz_accounts a LEFT JOIN biz_lines l ON l.company_id=a.company_id AND l.account=a.code LEFT JOIN biz_journals j ON j.company_id=l.company_id AND j.id=l.journal_id AND j.date<=? WHERE a.company_id=? GROUP BY a.code,a.name,a.class ORDER BY a.code`,from,from,from,to,cid),q(`SELECT kind,coalesce(sum(total-paid),0) balance,count(*) count FROM biz_net_docs WHERE company_id=? AND paid<total GROUP BY kind`,cid),q('SELECT coalesce(sum(value),0) value,coalesce(sum(qty),0) qty FROM biz_stock WHERE company_id=?',cid),q(`SELECT j.date,sum(CASE WHEN a.class='income' THEN l.credit-l.debit ELSE 0 END) income,sum(CASE WHEN a.class='expense' THEN l.debit-l.credit ELSE 0 END) expense FROM biz_journals j JOIN biz_lines l ON l.company_id=j.company_id AND l.journal_id=j.id JOIN biz_accounts a ON a.company_id=l.company_id AND a.code=l.account WHERE j.company_id=? AND j.date BETWEEN ? AND ? GROUP BY j.date ORDER BY j.date`,cid,from,to)],'read');const trial=ledger.rows.map(x=>({...x,closing:Number(x.opening)+Number(x.debit)-Number(x.credit)}));const sum=(a,f)=>a.reduce((n,x)=>n+f(x),0);const income=sum(trial.filter(x=>x.class==='income'),x=>Number(x.credit)-Number(x.debit)),expense=sum(trial.filter(x=>x.class==='expense'),x=>Number(x.debit)-Number(x.credit));res.json({from,to,trial,income,expense,result:income-expense,assets:sum(trial.filter(x=>x.class==='asset'),x=>x.closing),liabilities:-sum(trial.filter(x=>x.class==='liability'),x=>x.closing),equity:-sum(trial.filter(x=>['equity','income','expense'].includes(x.class)),x=>x.closing),currentBalances:docs.rows,stock:inv.rows[0],daily:daily.rows});});
const page=z.coerce.number().int().min(1).max(100000).default(1);
r.get('/documents',async(req,res)=>{const v=z.object({kind:z.enum(['sale','purchase']),page}).safeParse(req.query);if(!v.success)return res.status(400).json({error:'Filtros inválidos.'});const {kind,page:p}=v.data,cid=req.user.cid;const a=await rows(db,q(`SELECT d.id,d.ref,d.date,d.due,d.total original_total,d.total-coalesce((SELECT sum(n.net+n.tax) FROM biz_credit_notes n WHERE n.company_id=d.company_id AND n.doc_id=d.id),0) total,d.paid,p.name partner,c.date cancelled_at,c.reason cancel_reason FROM biz_docs d JOIN biz_partners p ON p.company_id=d.company_id AND p.id=d.partner_id LEFT JOIN biz_cancellations c ON c.company_id=d.company_id AND c.doc_id=d.id WHERE d.company_id=? AND d.kind=? ORDER BY d.date DESC,d.id LIMIT 101 OFFSET ?`,cid,kind,(p-1)*100));res.json({rows:a.slice(0,100),more:a.length>100});});
r.get('/journal',async(req,res)=>{const v=z.object({from:date,to:date,page}).safeParse(req.query);if(!v.success||v.data.from>v.data.to)return res.status(400).json({error:'Periodo inválido.'});const {from,to,page:p}=v.data,cid=req.user.cid;const a=await rows(db,q(`SELECT j.id,j.date,j.memo,j.source,l.n,l.account,l.debit,l.credit FROM biz_journals j JOIN biz_lines l ON l.company_id=j.company_id AND l.journal_id=j.id WHERE j.company_id=? AND j.date BETWEEN ? AND ? ORDER BY j.date,j.id,l.n LIMIT 101 OFFSET ?`,cid,from,to,(p-1)*100));res.json({rows:a.slice(0,100),more:a.length>100});});
r.post('/reverse-manual',admin,write(z.object({...base,journalId:id,reason:str(200)}),reverseManual));
r.post('/stock-adjust',admin,write(z.object({...base,itemId:id,direction:z.enum(['in','out']),qty:z.number().int().min(1).max(1e6),unitCost:money.max(1e9),reason:str(200)}),adjustStock));
r.post('/quotes',write(schemas.document.omit({kind:true}),createQuote));
r.post('/quote-convert',write(z.object({...base,quoteId:id,ref:str(80),due:date}),convertQuote));
r.get('/quotes',async(req,res)=>{const v=z.object({page}).safeParse(req.query);if(!v.success)return res.status(400).json({error:'Filtros inválidos.'});const a=await rows(db,q('SELECT q.id,q.ref,q.date,q.due,q.total,q.doc_id,p.name partner FROM biz_quotes q JOIN biz_partners p ON p.company_id=q.company_id AND p.id=q.partner_id WHERE q.company_id=? ORDER BY q.date DESC,q.id LIMIT 101 OFFSET ?',req.user.cid,(v.data.page-1)*100));res.json({rows:a.slice(0,100),more:a.length>100});});
r.get('/stock/:id',async(req,res)=>{const v=z.object({id,page}).safeParse({...req.params,...req.query});if(!v.success)return res.status(400).json({error:'Filtros inválidos.'});const a=await rows(db,q(`SELECT date,qty,value,balance_qty,balance_value FROM biz_stock_moves WHERE company_id=? AND item_id=? ORDER BY date DESC,rowid DESC LIMIT 101 OFFSET ?`,req.user.cid,v.data.id,(v.data.page-1)*100));res.json({rows:a.slice(0,100),more:a.length>100});});
// R5: alertas de lectura, limitadas a la empresa autenticada y al permiso de tesorería existente.
r.get('/alerts',async(req,res)=>{
 const cid=req.user.cid;
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const [docs,quotes,stock]=await db.batch([
  q(`SELECT kind, SUM(CASE WHEN due<? THEN 1 ELSE 0 END) overdue, SUM(CASE WHEN due>=? AND due<=date(?,'+7 days') THEN 1 ELSE 0 END) upcoming, SUM(CASE WHEN due<? THEN total-paid ELSE 0 END) overdue_balance FROM biz_net_docs WHERE company_id=? AND paid<total GROUP BY kind`,today,today,today,today,cid),
  q(`SELECT count(*) count FROM biz_quotes WHERE company_id=? AND doc_id IS NULL AND due<?`,cid,today),
  q(`SELECT count(*) count FROM biz_items i LEFT JOIN biz_stock s ON s.company_id=i.company_id AND s.item_id=i.id WHERE i.company_id=? AND i.kind='stock' AND coalesce(s.qty,0)=0 AND NOT EXISTS(SELECT 1 FROM biz_item_settings m WHERE m.company_id=i.company_id AND m.item_id=i.id AND m.active=0)`,cid)
 ],'read');
 res.json({today,documents:docs.rows,expiredQuotes:Number(quotes.rows[0]?.count||0),outOfStock:Number(stock.rows[0]?.count||0)});
});

// R7: analytics only, same authentication and treasury permissions as other business routes.
r.get('/workspace-r7',async(req,res)=>{
 const v=z.object({from:date,to:date}).safeParse(req.query);
 if(!v.success||v.data.from>v.data.to||Number(v.data.to.slice(0,4))-Number(v.data.from.slice(0,4))>4)return res.status(400).json({error:'Periodo inválido (máximo cinco años calendario).'});
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 res.set('Cache-Control','no-store');
 try{res.json(await readWorkspace(db,req.user.cid,v.data.from,v.data.to,today));}catch(e){return res.status(500).json({error:'No se pudo consultar el análisis empresarial.'});}
});

// R8: reads inherit authRequired and treasuryPermission. All catalog and CRM writes are admin-only.
const r8Kind=z.enum(['partners','items']);
const r8Page=z.object({query:z.string().max(150).default(''),page:z.coerce.number().int().min(1).max(100000).default(1),state:z.enum(['all','active','archived']).default('all')});
const r8Send=fn=>async(req,res)=>{res.set('Cache-Control','no-store');try{res.json(await fn(req));}catch(e){if(e.status)return res.status(e.status).json({error:e.message});return res.status(500).json({error:'No se pudo completar la consulta.'});}};
const r8Parse=(schema,data)=>{const v=schema.safeParse(data);if(!v.success)throw fail('Filtros inválidos.',400);return v.data;};
r.get('/r8/catalog/:kind',r8Send(req=>catalogPage(db,req.user.cid,r8Parse(r8Kind,req.params.kind),r8Parse(r8Page,req.query))));
const r8Partner=z.object({id,revision:z.number().int().min(0).max(1e9),name:str(150),active:z.boolean()});
r.post('/r8/partners/update',admin,write(r8Partner,(tx,u,b)=>updateCatalog(tx,u,'partners',b)));
r.post('/r8/items/update',admin,write(r8Partner.extend({price:money,minStock:z.number().int().min(0).max(1e9)}),(tx,u,b)=>updateCatalog(tx,u,'items',b)));
r.get('/r8/crm',r8Send(req=>crmBoard(db,req.user.cid,r8Parse(r8Page,req.query))));
r.post('/r8/crm',admin,write(z.object({id:id.optional(),revision:z.number().int().min(0).max(1e9).default(0),title:str(150),prospect:z.string().max(150).default(''),partnerId:id.nullable(),stage:z.enum(['lead','qualified','proposal','won','lost']),expected:money,followup:date.nullable(),note:z.string().max(1000).default('')}),saveOpportunity));
r.get('/r8/quote/:id',r8Send(req=>quoteDetail(db,req.user.cid,r8Parse(id,req.params.id))));
r.get('/r8/access',admin,(req,res)=>{res.set('Cache-Control','no-store');res.json({write:true});});

// R9: read-only endpoints inherit authRequired and treasuryPermission.
const r9Date=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function r9Read(schema,fn){return async(req,res)=>{res.set('Cache-Control','no-store');const v=schema.safeParse(req.query);if(!v.success)return res.status(400).json({error:'Filtros inválidos.'});try{const out=await fn(req.user.cid,v.data);if(out===null)return res.status(404).json({error:'Cuenta no disponible.'});res.json(out);}catch(e){return res.status(500).json({error:'No se pudo completar la consulta.'});}};}
r.get('/r9/search',r9Read(z.object({term:z.string().trim().min(2).max(100)}),(cid,b)=>searchERP(db,cid,b.term)));
r.get('/r9/cockpit',r9Read(z.object({month:z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/)}),(cid,b)=>cockpit(db,cid,b.month,r9Date())));
r.get('/r9/ledger',r9Read(z.object({account:code,from:date,to:date,page:z.coerce.number().int().min(1).max(100000).default(1)}).refine(b=>b.from<=b.to),(cid,b)=>ledger(db,cid,b.account,b.from,b.to,b.page)));

// R10: same permission gate as all business routes; mutations restricted to admin.
r.post('/r10/cancel',admin,write(z.object({...base,docId:id,reason:str(200)}),(tx,u,b)=>cancelDocument(tx,u,b,r9Date())));
r.get('/r10/activities/:id',r8Send(req=>activities(db,req.user.cid,r8Parse(id,req.params.id),r8Parse(z.coerce.number().int().min(1).max(100000).default(1),req.query.page))));
r.post('/r10/activities',admin,write(z.object({...base,opportunityId:id,kind:z.enum(['call','meeting','email','task','note']),detail:str(500)}),addActivity));
r.get('/r10/recent',r8Send(req=>recentDocuments(db,req.user.cid,r8Parse(z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/),req.query.month))));
const r10Location=z.union([z.literal('main'),id]);
r.get('/r10/warehouses',r8Send(req=>{const b=r8Parse(z.object({query:z.string().max(150).default(''),page:z.coerce.number().int().min(1).max(100000).default(1)}),req.query);return warehouseSnapshot(db,req.user.cid,b.query,b.page);}));
r.post('/r10/warehouses',admin,write(z.object({requestId:id,name:str(100)}),createWarehouse));
r.post('/r10/transfers',admin,write(z.object({...base,itemId:id,sourceId:r10Location,targetId:r10Location,qty:z.number().int().min(1).max(1e6),reason:str(200)}),(tx,u,b)=>transferStock(tx,u,b,r9Date())));

r.get('/r103/credit/:id',r8Send(req=>creditDetail(db,req.user.cid,r8Parse(id,req.params.id))));
r.post('/r103/credit',admin,write(z.object({...base,docId:id,lineN:z.number().int().min(1).max(100),qty:z.number().int().min(1).max(1e6),reason:str(200)}),(tx,u,b)=>creditNote(tx,u,b,r9Date())));
// R10.4: existing authentication and treasury gate, admin-only secondary sale.
r.get('/r104/locations',r8Send(async req=>({warehouses:[{id:'main',name:'Principal'},...(await rows(db,q('SELECT id,name FROM biz_warehouses WHERE company_id=? ORDER BY name,id',req.user.cid)))]})));
r.post('/r104/warehouse-sale',admin,write(schemas.document.extend({kind:z.literal('sale'),warehouseId:id}),(tx,u,b)=>warehouseSale(tx,u,b,r9Date())));
r.get('/r104/inventory',r9Read(z.object({from:date,to:date,query:z.string().max(150).default(''),state:z.enum(['all','low','zero','idle']).default('all'),page}).refine(b=>b.from<=b.to&&Number(b.to.slice(0,4))-Number(b.from.slice(0,4))<=4),(cid,b)=>inventoryInsight(db,cid,b)));
// R10.5: explicit, already-executed refund recording and read-only corporate reporting.
r.post('/r105/credit',admin,write(z.object({...base,docId:id,lineN:z.number().int().min(1).max(100),qty:z.number().int().min(1).max(1e6),reason:str(200),expectedRefund:money,refundReference:z.string().trim().max(200)}),(tx,u,b)=>creditNote(tx,u,{...b,refundMode:true},r9Date())));
const r105Filter=z.object({from:date,to:date,group:z.enum(['customer','product','service']),query:z.string().max(150).default(''),format:z.enum(['json','xlsx','pdf']).default('json')}).refine(b=>b.from<=b.to&&Number(b.to.slice(0,4))-Number(b.from.slice(0,4))<=4);
r.get('/r105/profit',async(req,res)=>{res.set('Cache-Control','no-store');const v=r105Filter.safeParse(req.query);if(!v.success)return res.status(400).json({error:'Periodo o filtros inválidos.'});try{const d=await profitability(db,req.user.cid,v.data);if(v.data.format==='json')return res.json(d);const format=v.data.format,buffer=await financeWorker('corporate-'+format,d);res.set('Content-Disposition',`attachment; filename="SISFIA-rentabilidad-${v.data.to}.${format}"`);res.type(format==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');return res.send(buffer);}catch(e){return res.status(e.status||500).json({error:e.status?e.message:'No se pudo generar el informe.'});}});
r.get('/r105/health',admin,r8Send(req=>businessHealth(db,req.user.cid)));

export default r;
