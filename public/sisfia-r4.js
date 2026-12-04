/* Read-only executive view: use the existing authenticated API and navigation. */
(function(){'use strict';
const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
const root=$('#r4-executive'),quick=$('#r4-quick'),dash=$('#t-dash'),app=$('#app-view'),period=$('#d-period');
if(!root||!quick||!dash||!app||!period)return;
const months=['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Set','Oct','Nov','Dic'];
const nav=dest=>$(`#nav button[data-t="${dest}"]`);
const permitted=dest=>!!window.NavUI?.permitted(nav(dest));
const active=()=>!app.classList.contains('hidden')&&dash.classList.contains('on');
const cents=n=>{const v=Number(n??0);if(!Number.isSafeInteger(v))throw Error('Importe inválido');return v;};
const money=n=>'S/ '+(cents(n)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
let generation=0,last='',queued=false;
function clear(){window.SISFIAConsolidation?.enterpriseStatus();generation++;last='';$('#r4-kpis').replaceChildren();$('#r4-chart').replaceChildren();$('#r4-month-table').replaceChildren();$('#r4-expenses').replaceChildren();$('#r4-charts').hidden=true;$('#r4-status').textContent='';$('#r4-period').textContent='';}
function card(label,value,note){const e=el('div','r4-kpi');e.append(el('span','',label),el('strong','',money(value)),el('small','',note));return e;}
function table(data){const t=el('table'),head=el('thead'),row=el('tr');for(const label of ['Mes','Ingresos','Gastos'])row.append(el('th','',label));head.append(row);t.append(head);const body=el('tbody');for(const x of data){const tr=el('tr');tr.append(el('td','',x.name),el('td','',money(x.income)),el('td','',money(x.expense)));body.append(tr);}t.append(body);return t;}
// R10: use positive net expenses for composition; retain signed account values in the existing list.
function expenseDonut(dest,expenses){const positive=expenses.filter(x=>x.value>0),total=positive.reduce((s,x)=>s+x.value,0);if(!total)return;const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 140 140');svg.setAttribute('role','img');svg.setAttribute('aria-label','Distribución de gastos netos positivos');const colors=['#176d9c','#2b9b92','#d5a24c','#7c8eb3','#a66e84','#81949c'];const groups=positive.slice(0,5);if(positive.length>5)groups.push({label:'Otros',value:positive.slice(5).reduce((s,x)=>s+x.value,0)});let offset=0;const C=2*Math.PI*51;for(const [i,x] of groups.entries()){const c=document.createElementNS(ns,'circle');for(const [k,v] of Object.entries({cx:70,cy:70,r:51,fill:'none',stroke:colors[i], 'stroke-width':18,'stroke-dasharray':`${C*x.value/total} ${C}`, 'stroke-dashoffset':-offset,transform:'rotate(-90 70 70)'}))c.setAttribute(k,String(v));const title=document.createElementNS(ns,'title');title.textContent=x.label+' · '+money(x.value);c.append(title);svg.append(c);offset+=C*x.value/total;}const wrap=el('div','r10-exp-grid'),legend=el('div','');for(const [i,x] of groups.entries()){const row=el('div','r4-exp-row'),dot=el('span','',x.label+' · '+(100*x.value/total).toFixed(1)+' %');dot.style.borderLeft='3px solid '+colors[i];dot.style.paddingLeft='5px';row.append(dot);legend.append(row);}wrap.append(svg,legend);dest.prepend(wrap);dest.append(el('p','muted','Composición de gastos netos positivos; reversos netos negativos se muestran en el detalle firmado.'));}

function render(d,year){
 window.SISFIAConsolidation?.enterprise(d,year);
 const a=(d.currentBalances||[]).find(x=>x.kind==='sale'),p=(d.currentBalances||[]).find(x=>x.kind==='purchase');
 $('#r4-kpis').replaceChildren(card('Ingresos del año',d.income,'Devengado · libro ERP'),card('Gastos del año',d.expense,'Devengado · libro ERP'),card('Resultado del año',d.result,'Ingresos menos gastos'),card('Por cobrar',a?.balance,`${Number(a?.count||0)} documentos · saldo actual`),card('Por pagar',p?.balance,`${Number(p?.count||0)} documentos · saldo actual`),card('Caja y bancos',d.trial?.find(x=>x.code==='101')?.closing,'Cuenta 101 al cierre del año'));
 const data=months.map(name=>({name,income:0,expense:0}));
 for(const x of d.daily||[]){if(!String(x.date).startsWith(year+'-'))continue;const i=Number(String(x.date).slice(5,7))-1;if(i<0||i>11||!Number.isInteger(i))continue;data[i].income+=cents(x.income);data[i].expense+=cents(x.expense);}
 const max=Math.max(1,...data.flatMap(x=>[Math.abs(x.income),Math.abs(x.expense)]));const plot=el('div','r4-plot');plot.setAttribute('aria-hidden','true');
 for(const x of data){const month=el('div','r4-month'),bars=el('div','r4-bars');for(const [label,v] of [['Ingresos',x.income],['Gastos',x.expense]]){const bar=el('div','r4-bar'),fill=el('i');bar.title=`${x.name} · ${label}: ${money(v)}`;fill.style.height=(Math.abs(v)/max*49)+'%';fill.style[v>=0?'bottom':'top']='50%';bar.append(fill);bars.append(bar);}month.append(bars,el('small','',x.name));plot.append(month);}
 $('#r4-chart').replaceChildren(plot);$('#r4-month-table').replaceChildren(table(data));
 const expenses=(d.trial||[]).filter(x=>x.class==='expense').map(x=>({label:String(x.name),value:cents(x.debit)-cents(x.credit)})).filter(x=>x.value!==0).sort((a,b)=>Math.abs(b.value)-Math.abs(a.value));
 const dest=$('#r4-expenses');dest.replaceChildren();const m=Math.max(1,...expenses.map(x=>Math.abs(x.value)));for(const x of expenses){const row=el('div','r4-exp-row'),track=el('div','r4-track'),bar=el('i');bar.style.width=(Math.abs(x.value)/m*100)+'%';row.append(el('span','',x.label),el('b','',money(x.value)),track);track.append(bar);dest.append(row);}
 if(!expenses.length)dest.append(el('p','muted','Sin gastos contabilizados en el año.'));else dest.append(el('p','muted','Barras por magnitud; los importes conservan su signo.'));
 expenseDonut(dest,expenses);$('#r4-charts').hidden=false;$('#r4-status').textContent='';
}
async function load(force=false){if(!active()||!permitted('business')){clear();root.hidden=true;return;}root.hidden=false;const year=period.value.slice(0,4);if(!/^20\d{2}$/.test(year)){clear();$('#r4-status').textContent='Selecciona un periodo válido.';return;}if(!force&&last===year)return;clear();last=year;const ticket=generation;$('#r4-period').textContent=`Año ${year} · enero a diciembre`;$('#r4-status').textContent='Consultando libro empresarial…';
 try{const d=await window.AppCore.api(`/business/dashboard?from=${year}-01-01&to=${year}-12-31`);if(ticket!==generation||!active()||!permitted('business'))return;render(d,year);}catch(e){if(ticket!==generation)return;clear();last=year;$('#r4-period').textContent=`Año ${year}`;$('#r4-status').textContent='No se pudo consultar el libro empresarial. Usa Actualizar para reintentar.';window.SISFIAConsolidation?.enterpriseStatus(true);}
}
function sync(){queued=false;let n=0;for(const b of all('#r4-quick [data-r4-go]')){b.hidden=!active()||!permitted(b.dataset.r4Go);if(!b.hidden)n++;}quick.hidden=!n;void load();}
function schedule(){if(!queued){queued=true;queueMicrotask(sync);}}
quick.addEventListener('click',e=>{const b=e.target.closest('[data-r4-go]');if(!b||b.hidden||!active()||!permitted(b.dataset.r4Go))return;const dest=b.dataset.r4Go;nav(dest).click();if(dest==='business'&&$('#t-business').classList.contains('on')){const t=$(`[data-biz-tab="${b.dataset.r4Tab}"]`);if(t&&!t.disabled&&!t.hidden)t.click();}});
$('#r4-refresh').onclick=()=>void load(true);period.addEventListener('change',()=>void load(true));
for(const id of ['d-current','d-last'])$('#'+id)?.addEventListener('click',schedule);
const observer=new MutationObserver(schedule);observer.observe(app,{attributes:true,attributeFilter:['class']});observer.observe(dash,{attributes:true,attributeFilter:['class']});for(const b of all('#nav button[data-t]'))observer.observe(b,{attributes:true,attributeFilter:['hidden','class','style']});schedule();
})();
