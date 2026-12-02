import {normalize,familyFor,suggestCategory} from './finance-core.js';
export const DIM={month:'Mes',date:'Día',family:'Familia',rubro:'Rubro analítico',sub:'Subrubro',provider:'Proveedor',center:'Centro de costos',source:'Origen',status:'Estado',bank:'Banco destino',nature:'Naturaleza orientativa',original:'Rubro registrado'};
const n=normalize;
export function classify(category,concept,provider=''){
 const original=String(category||'Sin clasificar'),c=n(concept),p=n(provider),o=n(original),broad=/^(sin clasificar|otros|servicios basicos|servicios generales|tecnologia|tecnologia y comunicaciones|telefonia e internet|adquisiciones|abastecimiento|mantenimiento e infraestructura|servicios profesionales|personal y honorarios|compras por detallar)$/i.test(o);
 const result=(family,rubro,sub,nature='Variable',review=false)=>({family,rubro,sub,nature,review,original});
 const utility=(sub,review=false)=>result('Servicios generales','Servicios básicos',sub,'Recurrente',review);
 const telecom=(sub,review=false)=>result('Tecnología y comunicaciones','Telecomunicaciones',sub,'Recurrente',review);
 if(o==='energia electrica')return utility('Energía eléctrica');if(o==='agua y alcantarillado')return utility('Agua y alcantarillado');if(o==='gas')return utility('Gas');
 const confirmed={'internet institucional':'Internet institucional','telefonia fija':'Telefonía fija','telefonia movil':'Telefonía móvil','planes de datos':'Planes de datos','paquetes de telecomunicaciones':'Paquetes de telecomunicaciones'};if(Object.hasOwn(confirmed,o))return telecom(confirmed[o]);
 const telecomLabel=/^(internet institucional|telefonia fija|telefonia movil|planes de datos|paquetes de telecomunicaciones|telecomunicaciones sin desglose|telecomunicaciones)$/.test(o);
 if(o==='servicios basicos sin desglose')return utility('Servicios básicos sin desglose',true);
 if(o==='telecomunicaciones sin desglose')return telecom('Telecomunicaciones sin desglose',true);
 if(!broad&&!telecomLabel&&!['energia electrica','agua y alcantarillado','gas','servicios basicos sin desglose'].includes(o))return result(familyFor(original,concept),original,original,/^(alquiler|haberes|seguridad|seguros|asesoria contable)$/.test(o)?'Recurrente':'Variable',familyFor(original,concept)==='Otros / por revisar');
 if(/\b(mantenimiento|reparacion|instalacion|compra|adquisicion|materiales?|equipos?)\b/.test(c)&&!/\b(recibo|consumo|facturacion|mensualidad)\b/.test(c)){
  const s=suggestCategory(concept);return result(familyFor(s,concept),s,s,'Variable',s==='Sin clasificar');
 }
 const water=/\b(sedapal|agua potable|alcantarillado|(?:recibo|servicio|consumo) (?:de )?agua)\b/.test(c+' '+p)||o==='agua y alcantarillado';
 const energy=/\b(electricidad|energia electrica|recibo (?:de )?luz|consumo (?:de )?luz|luz del sur|pluz|enel)\b/.test(c+' '+p)||o==='energia electrica';
 const gas=/\b(gas natural|calidda|recibo (?:de )?gas)\b/.test(c+' '+p)||o==='gas';
 const internet=/\b(internet|fibra optica|banda ancha)\b/.test(c)||o==='internet institucional';
 const fixed=/\b(telefonia fija|telefono fijo|linea fija)\b/.test(c)||o==='telefonia fija';
 const mobile=/\b(telefonia movil|telefono movil|celulares?|linea movil)\b/.test(c)||o==='telefonia movil';
 const data=/\b(plan(?:es)? de datos|datos moviles)\b/.test(c)||o==='planes de datos';
 const phone=/\b(telefonia|telefonos?)\b/.test(c)||o==='telefonia e internet'||telecomLabel||/\b(movistar|entel|integratel|claro|bitel)\b/.test(p);
 const tele=internet||fixed||mobile||data||phone;
 if(Number(water)+Number(energy)+Number(gas)+Number(!!tele)>1)return result('Otros / por revisar','Servicios combinados','Sin desglose','Por revisar',true);
 if(water)return utility('Agua y alcantarillado');if(energy)return utility('Energía eléctrica');if(gas)return utility('Gas');
 if((internet&&(fixed||mobile||data||/\b(telefonia|telefono)\b/.test(c)))||(fixed&&mobile)||o==='paquetes de telecomunicaciones')return telecom('Paquetes de telecomunicaciones',true);
 if(internet)return telecom('Internet institucional');if(fixed)return telecom('Telefonía fija');if(mobile&&!data)return telecom('Telefonía móvil');if(data&&!mobile)return telecom('Planes de datos');if(mobile&&data)return telecom('Paquetes de telecomunicaciones',true);if(phone)return telecom('Telecomunicaciones sin desglose',true);
 if(o==='servicios basicos'||o==='servicios generales')return utility('Servicios básicos sin desglose',true);
 const s=suggestCategory(concept);const rubro=s==='Sin clasificar'?original:s;
 return result(familyFor(rubro,concept),rubro,rubro,'Por revisar',true);
}
export const cents=x=>Math.round(Number(x||0)*100);
export function makeRow(o,{source='Operación',id=o.id,opId=o.id,date=o.date,originalDate=o.original_date||o.date,amount=o.amount,concept=o.concept,provider=o.provider_display||o.provider_name||o.provider||'Sin identificar',category=o.category,storedCategory=o.category,center=o.center||'Sin asignar',receipt=o.receipt||'',reference=[o.source_file,o.source_ref].filter(Boolean).join(' · '),status=o.status||'Pagado',bank=o.bank||'Sin dato'}={}){return {key:source+':'+id+':'+opId,id:Number(id),opId:Number(opId),date,originalDate,month:date.slice(0,7),concept:String(concept||''),provider:String(provider),receipt:String(receipt),reference:String(reference),center:String(center),status,bank,source,cents:cents(amount),...classify(category,concept,provider),original:String(storedCategory||'Sin clasificar')};}
export function cross(rows,f){
 const q=n(f.q),valid=rows.filter(r=>(!f.status||r.status===f.status)&&(!f.rubro||r.rubro===f.rubro)&&(!f.family||r.family===f.family)&&(!f.review||r.review)&&(!q||n([r.concept,r.provider,r.receipt,r.reference,r.original,r.sub,r.rubro,r.family,r.center].join(' ')).includes(q))&&r.date>=f.from&&r.date<=f.to);
 const keys=new Set(),columns=f.col==='month'?Array.from({length:12},(_,i)=>f.year+'-'+String(i+1).padStart(2,'0')).filter(m=>m>=f.from.slice(0,7)&&m<=f.to.slice(0,7)):[];
 const groups=new Map(),total={cents:0,paid:0,pending:0,count:0},totalsByColumn=Object.create(null);
 for(const r of valid){const a=r[f.row]||'Sin dato',b=f.col==='none'?'Total':r[f.col]||'Sin dato';keys.add(b);let g=groups.get(a);if(!g){g={label:a,cells:Object.create(null),cents:0,paid:0,pending:0,count:0};groups.set(a,g)}g.cells[b]=(g.cells[b]||0)+r.cents;totalsByColumn[b]=(Object.hasOwn(totalsByColumn,b)?totalsByColumn[b]:0)+r.cents;for(const x of [g,total]){x.cents+=r.cents;x.count++;if(r.status==='Pagado')x.paid+=r.cents;else if(r.status==='Pendiente')x.pending+=r.cents;}}
 const cols=f.col==='none'?[]:f.col==='month'?columns:[...keys].sort((a,b)=>a.localeCompare(b,'es'));if(cols.length>60||groups.size>1000)throw Object.assign(Error('Demasiadas categorías cruzadas. Reduce los filtros o selecciona mes.'),{status:422});
 return {rows:valid,columns:cols,groups:[...groups.values()].sort((a,b)=>f.row==='month'||f.row==='date'?a.label.localeCompare(b.label):b.cents-a.cents||a.label.localeCompare(b.label,'es')),total,totalsByColumn};
}
export function projection(rows,months,growth,students,fee,enrollment,payments,collection){
 const seen=new Set(months),groups=new Map();for(const r of rows)if(r.status==='Pagado'&&seen.has(r.month)){const g=groups.get(r.sub)||{sub:r.sub,cents:0};g.cents+=r.cents;groups.set(r.sub,g)}
 const lines=[...groups.values()].map(g=>({...g,annual:Math.round(g.cents/seen.size*12*(1+growth/100))})).sort((a,b)=>b.annual-a.annual);const expense=lines.reduce((s,r)=>s+r.annual,0),income=cents(students*(enrollment+fee*payments*collection/100));return {months:[...seen],growth,students,fee,enrollment,payments,collection,lines,expense,income,balance:income-expense};
}
