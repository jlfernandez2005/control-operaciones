// R10.9: one live, tenant-scoped authentication read. Never cache authorization.
export async function authContext(db,uid,cid,sh){
 if(!Number.isSafeInteger(uid)||uid<1||!Number.isSafeInteger(cid)||cid<1||typeof sh!=='string'||!/^[a-f0-9]{64}$/.test(sh))return null;
 const {rows}=await db.execute({sql:`SELECT u.id,u.company_id,u.role,u.pass_hash,u.must_change,
 s.sid_hash AS session_id,s.created AS session_created,s.seen AS session_seen,s.expires AS session_expires,s.mfa AS session_mfa,s.payroll_until AS session_payroll_until,
 m.user_id AS enrollment_id,m.enabled AS enrollment_enabled,p.require_mfa AS policy_require_mfa
 FROM users u LEFT JOIN auth_sessions s ON s.user_id=u.id AND s.company_id=u.company_id AND s.sid_hash=?
 LEFT JOIN auth_mfa m ON m.user_id=u.id AND m.company_id=u.company_id
 LEFT JOIN erp_policy p ON p.company_id=u.company_id
 WHERE u.id=? AND u.company_id=? AND u.active=1`,args:[sh,uid,cid]});
 if(rows.length!==1)return null;
 const r=rows[0];return {user:{id:r.id,company_id:r.company_id,role:r.role,pass_hash:r.pass_hash,must_change:r.must_change},session:r.session_id==null?null:{created:r.session_created,seen:r.session_seen,expires:r.session_expires,mfa:r.session_mfa,payroll_until:r.session_payroll_until},mfa:r.enrollment_id==null?null:{enabled:r.enrollment_enabled},policy:{require_mfa:r.policy_require_mfa}};
}
// Fixed labels only. Never retain URLs, parameters, identifiers or request content.
const areas=Object.freeze({auth:'Acceso',security:'Seguridad',ops:'Operaciones',prov:'Proveedores',cc:'Caja chica',users:'Usuarios',companies:'Empresas',export:'Exportación',audit:'Auditoría',finance:'Finanzas',intelligence:'Análisis financiero',budget:'Presupuesto',flow:'Flujo',treasury:'Tesorería',payroll:'Planillas',erp:'Administración',daily:'Reporte diario',enterprise:'Centro empresarial',business:'Libro ERP'});
export function requestArea(url){const k=typeof url==='string'?url.match(/^\/api\/([a-z]+)(?:[/?]|$)/)?.[1]:null;return k&&Object.hasOwn(areas,k)?k:'other';}
export function summarizeAreas(samples){const grouped=new Map();for(const x of samples){const k=Object.hasOwn(areas,x[3])?x[3]:'other';if(!grouped.has(k))grouped.set(k,[]);grouped.get(k).push(x);}return [...grouped].map(([key,a])=>{const times=a.map(x=>x[1]).sort((x,y)=>x-y);const pct=p=>Math.round(times[Math.ceil(p*times.length)-1]);return {area:Object.hasOwn(areas,key)?areas[key]:'Otros',samples:a.length,p50ms:pct(.5),p95ms:pct(.95),serverErrors:a.filter(x=>x[2]>=500).length};}).sort((a,b)=>b.p95ms-a.p95ms||a.area.localeCompare(b.area));}
