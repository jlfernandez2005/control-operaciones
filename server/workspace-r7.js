// Read-only analytics. Every statement is scoped by the authenticated company.
import {q,validDate} from './business-core.js';
export function workspaceQueries(cid,from,to,today){
 if(!Number.isSafeInteger(Number(cid))||Number(cid)<1||![from,to,today].every(validDate)||from>to)throw new Error('Periodo o empresa no válido');
 return [
 // Only entries through the cutoff; do not count future lines in the period.
 q(`SELECT a.code,a.name,a.class,COALESCE(SUM(CASE WHEN j.date<? THEN l.debit-l.credit ELSE 0 END),0) opening,COALESCE(SUM(CASE WHEN j.date BETWEEN ? AND ? THEN l.debit ELSE 0 END),0) debit,COALESCE(SUM(CASE WHEN j.date BETWEEN ? AND ? THEN l.credit ELSE 0 END),0) credit FROM biz_accounts a LEFT JOIN biz_lines l ON l.company_id=a.company_id AND l.account=a.code LEFT JOIN biz_journals j ON j.company_id=l.company_id AND j.id=l.journal_id WHERE a.company_id=? GROUP BY a.code,a.name,a.class ORDER BY a.code`,from,from,to,from,to,cid),
 q(`SELECT substr(j.date,1,7) month,SUM(CASE WHEN a.class='income' THEN l.credit-l.debit ELSE 0 END) income,SUM(CASE WHEN a.class='expense' THEN l.debit-l.credit ELSE 0 END) expense FROM biz_journals j JOIN biz_lines l ON l.company_id=j.company_id AND l.journal_id=j.id JOIN biz_accounts a ON a.company_id=l.company_id AND a.code=l.account WHERE j.company_id=? AND j.date BETWEEN ? AND ? GROUP BY substr(j.date,1,7) ORDER BY month`,cid,from,to),
 q(`SELECT d.kind,COUNT(*) documents,COALESCE(SUM(d.total),0) total FROM biz_active_docs d WHERE d.company_id=? AND d.date BETWEEN ? AND ? GROUP BY d.kind`,cid,from,to),
 q(`SELECT d.kind,CASE WHEN d.due>=? THEN 'current' WHEN d.due>=date(?,'-30 days') THEN '1-30' WHEN d.due>=date(?,'-60 days') THEN '31-60' WHEN d.due>=date(?,'-90 days') THEN '61-90' ELSE '90+' END bucket,COUNT(*) documents,SUM(d.total-d.paid) balance FROM biz_active_docs d WHERE d.company_id=? AND d.total>d.paid GROUP BY d.kind,bucket`,today,today,today,today,cid),
 q(`SELECT d.kind,d.ref,d.date,d.due,d.total,d.paid,p.name partner FROM biz_active_docs d JOIN biz_partners p ON p.company_id=d.company_id AND p.id=d.partner_id WHERE d.company_id=? AND d.total>d.paid ORDER BY d.due,d.id LIMIT 101`,cid),
 q(`SELECT d.kind,p.name,COUNT(*) documents,SUM(d.total) total FROM biz_active_docs d JOIN biz_partners p ON p.company_id=d.company_id AND p.id=d.partner_id WHERE d.company_id=? AND d.date BETWEEN ? AND ? GROUP BY d.kind,p.id,p.name ORDER BY total DESC,p.name LIMIT 101`,cid,from,to),
 q(`SELECT COUNT(*) products,COALESCE(SUM(CASE WHEN COALESCE(s.qty,0)=0 THEN 1 ELSE 0 END),0) empty,COALESCE(SUM(CASE WHEN COALESCE(s.qty,0)>0 AND COALESCE(s.qty,0)<=COALESCE(m.min_stock,5) THEN 1 ELSE 0 END),0) low,COALESCE(SUM(s.value),0) value FROM biz_items i LEFT JOIN biz_stock s ON s.company_id=i.company_id AND s.item_id=i.id LEFT JOIN biz_item_settings m ON m.company_id=i.company_id AND m.item_id=i.id WHERE i.company_id=? AND i.kind='stock' AND COALESCE(m.active,1)=1`,cid),
 q(`SELECT i.sku,i.name,COALESCE(s.qty,0) qty,COALESCE(s.value,0) value,COALESCE(m.min_stock,5) min_stock,(SELECT MAX(m.date) FROM biz_stock_moves m WHERE m.company_id=i.company_id AND m.item_id=i.id) last_move FROM biz_items i LEFT JOIN biz_stock s ON s.company_id=i.company_id AND s.item_id=i.id LEFT JOIN biz_item_settings m ON m.company_id=i.company_id AND m.item_id=i.id WHERE i.company_id=? AND i.kind='stock' AND COALESCE(m.active,1)=1 ORDER BY COALESCE(s.qty,0),i.sku LIMIT 201`,cid),
 q(`SELECT CASE WHEN doc_id IS NOT NULL THEN 'converted' WHEN due<? THEN 'expired' ELSE 'open' END stage,COUNT(*) documents,SUM(total) total FROM biz_quotes WHERE company_id=? GROUP BY stage`,today,cid),
 q(`SELECT q.ref,q.date,q.due,q.total,p.name partner,CASE WHEN q.doc_id IS NOT NULL THEN 'converted' WHEN q.due<? THEN 'expired' ELSE 'open' END stage FROM biz_quotes q JOIN biz_partners p ON p.company_id=q.company_id AND p.id=q.partner_id WHERE q.company_id=? ORDER BY q.date DESC,q.id LIMIT 101`,today,cid),
 q(`SELECT COUNT(*) customers FROM biz_partners WHERE company_id=? AND kind IN ('customer','both')`,cid)
 ];
}
function n(v){const x=Number(v??0);if(!Number.isSafeInteger(x))throw new Error('Importe fuera de rango seguro');return x;}
function sum(arr,f){return arr.reduce((a,x)=>n(a+f(x)),0);}
export async function readWorkspace(db,cid,from,to,today){
 const out=(await db.batch(workspaceQueries(cid,from,to,today),'read')).map(x=>x.rows);
 const [ledger,months,docTotals,aging,documents,partners,inventory,products,quoteTotals,quotes,customers]=out;
 const trial=ledger.map(x=>({...x,opening:n(x.opening),debit:n(x.debit),credit:n(x.credit),closing:n(n(x.opening)+n(x.debit)-n(x.credit))}));
 const classSum=(c,f)=>sum(trial.filter(x=>x.class===c),f);
 const income=classSum('income',x=>x.credit-x.debit),expense=classSum('expense',x=>x.debit-x.credit),assets=classSum('asset',x=>x.closing),liabilities=-classSum('liability',x=>x.closing),equity=-sum(trial.filter(x=>['equity','income','expense'].includes(x.class)),x=>x.closing);
 return {from,to,today,trial,months,docTotals,aging,documents:documents.slice(0,100),partners:partners.slice(0,100),inventory:inventory[0],products:products.slice(0,200),quoteTotals,quotes:quotes.slice(0,100),customers:n(customers[0]?.customers),truncated:{documents:documents.length>100,partners:partners.length>100,products:products.length>200,quotes:quotes.length>100},summary:{income,expense,result:n(income-expense),assets,liabilities,equity,liquidity:trial.find(x=>x.code==='101')?.closing??0,check:n(assets-liabilities-equity),debit:sum(trial,x=>x.debit),credit:sum(trial,x=>x.credit)}};
}
