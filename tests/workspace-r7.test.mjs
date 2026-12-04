import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import {readWorkspace,workspaceQueries} from '../server/workspace-r7.js';
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE companies(id INTEGER PRIMARY KEY);CREATE TABLE users(id INTEGER PRIMARY KEY);INSERT INTO companies VALUES(1),(2);INSERT INTO users VALUES(1),(2);');sql.exec(fs.readFileSync(new URL('../server/business-schema.sql',import.meta.url),'utf8'));
 const run=(q,...args)=>sql.prepare(q).run(...args);
 for(const c of [1,2]){
 for(const [code,name,klass] of [['101','Caja','asset'],['121','Cobros','asset'],['421','Pagos','liability'],['501','Capital','equity'],['701','Ventas','income'],['631','Gastos','expense']])run('INSERT INTO biz_accounts VALUES(?,?,?,?)',c,code,name,klass);
 run('INSERT INTO biz_partners VALUES(?,?,?,?,?)',c,'p','Cliente '+c,'','both');run('INSERT INTO biz_items VALUES(?,?,?,?,?,?)',c,'i','SKU','Producto '+c,'stock',100);
 run('INSERT INTO biz_stock VALUES(?,?,?,?)',c,'i',3,c*300);
 const journal=(id,date,dr,cr,amount)=>{run('INSERT INTO biz_journals(company_id,id,date,memo,source,ref,request_hash,created_by) VALUES(?,?,?,?,?,?,?,?)',c,id,date,id,'manual',id,'hash',c);run('INSERT INTO biz_lines VALUES(?,?,?,?,?,?)',c,id,1,dr,amount,0);run('INSERT INTO biz_lines VALUES(?,?,?,?,?,?)',c,id,2,cr,0,amount);};
 journal('opening','2025-12-31','101','501',10000*c);journal('sale','2026-01-05','121','701',2500*c);journal('expense','2026-01-06','631','421',1000*c);journal('future','2026-03-01','101','701',90000*c);
 run('INSERT INTO biz_docs VALUES(?,?,?,?,?,?,?,?,?,?)',c,'d','sale','F001','p','2026-01-05','2026-01-10',2500*c,500*c,'sale');
 run('INSERT INTO biz_quotes(company_id,id,ref,partner_id,date,due,total,lines_json,request_hash,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)',c,'q','C001','p','2026-01-01','2026-01-10',4000*c,'[]','hash',c);
 }
 return {sql,db:{batch:async statements=>statements.map(s=>({rows:sql.prepare(s.sql).all(...s.args)}))}};
}
test('R7 period cutoff excludes future journals, retains opening balances, balances equation',async()=>{const {sql,db}=fixture();try{const x=await readWorkspace(db,1,'2026-01-01','2026-01-31','2026-02-15');assert.equal(x.summary.income,2500);assert.equal(x.summary.expense,1000);assert.equal(x.summary.result,1500);assert.equal(x.summary.liquidity,10000);assert.equal(x.summary.assets,12500);assert.equal(x.summary.liabilities,1000);assert.equal(x.summary.equity,11500);assert.equal(x.summary.check,0);assert.equal(x.summary.debit,x.summary.credit);assert.equal(x.months.length,1);}finally{sql.close();}});
test('R7 aging, inventory, quotes and tenant isolation',async()=>{const {sql,db}=fixture();try{const x=await readWorkspace(db,1,'2026-01-01','2026-01-31','2026-02-15');const y=await readWorkspace(db,2,'2026-01-01','2026-01-31','2026-02-15');assert.equal(x.aging[0].bucket,'31-60');assert.equal(x.aging[0].balance,2000);assert.equal(y.aging[0].balance,4000);assert.equal(x.inventory.low,1);assert.equal(x.inventory.value,300);assert.equal(x.products[0].name,'Producto 1');assert.equal(x.quotes[0].partner,'Cliente 1');assert.equal(x.quoteTotals[0].stage,'expired');assert.equal(x.quoteTotals[0].total,4000);assert.equal(x.customers,1);}finally{sql.close();}});
test('R7 empty company does not invent activity, rejects invalid dates',async()=>{const {sql,db}=fixture();try{const x=await readWorkspace(db,3,'2026-01-01','2026-01-31','2026-02-15');assert.equal(x.summary.result,0);assert.equal(x.inventory.products,0);assert.equal(x.documents.length,0);assert.equal(x.quotes.length,0);assert.throws(()=>workspaceQueries(1,'2026-02-31','2026-03-01','2026-03-01'));}finally{sql.close();}});
