import express from 'express';
import { db } from '../db.js';
import { authRequired, roleRequired, cookieOptions } from '../auth.js';
import {foundationAudit,validYear} from '../audit-r106.js';
import {keyAvailable} from '../security-core.js';
import {diagnostics,auditKey,checkpoint,verifyCheckpoint} from '../recovery-r108.js';

const r = express.Router();
r.use(authRequired, roleRequired('admin'));
r.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});

r.get('/', async (req, res) => {
  const { user, action, entity, from, to, limit = 200, offset = 0 } = req.query;
  const where = ['a.company_id = ?'];
  const params = [req.user.cid];
  if (user) { where.push('a.user_id = ?'); params.push(Number(user)); }
  if (action) { where.push('a.action = ?'); params.push(action); }
  if (entity) { where.push('a.entity = ?'); params.push(entity); }
  if (from) { where.push('date(a.created_at) >= date(?)'); params.push(from); }
  if (to) { where.push('date(a.created_at) <= date(?)'); params.push(to); }

  const sql = `SELECT a.id, a.created_at, a.action, a.entity, a.entity_id, a.payload,
                      a.ip, a.ua, u.username, u.name AS user_name
               FROM audit a LEFT JOIN users u ON u.id = a.user_id AND u.company_id=a.company_id
               WHERE ${where.join(' AND ')}
               ORDER BY a.id DESC LIMIT ? OFFSET ?`;
  const l=Number(limit), o=Number(offset);
  if(!Number.isInteger(l)||l<1||l>200||!Number.isInteger(o)||o<0)return res.status(400).json({error:"Paginación inválida"});
  const rows = (await db.execute({sql,args:[...params,l,o]})).rows;
  const total = (await db.execute({sql:`SELECT COUNT(*) c FROM audit a WHERE ${where.join(' AND ')}`,args:params})).rows[0].c;
  res.json({ total, rows });
});

r.get('/export.csv', async (req, res) => {
  if(!req.user.mfa||req.user.payrollUntil<=Date.now())return res.status(403).json({error:'Desbloquea Seguridad con contraseña y segundo factor para exportar auditoría.'});
  const rows = (await db.execute({sql:`SELECT a.id, a.created_at, u.username, a.action, a.entity, a.entity_id, a.ip, a.payload
                           FROM audit a LEFT JOIN users u ON u.id = a.user_id AND u.company_id=a.company_id
                           WHERE a.company_id = ? ORDER BY a.id DESC`,args:[req.user.cid]})).rows;
  const header = 'id,created_at,username,action,entity,entity_id,ip,payload\n';
  const body = rows.map(x => [x.id, x.created_at, x.username || '', x.action, x.entity, x.entity_id || '', x.ip || '', (x.payload || '')]
    .map(v => `"${String(v).replace(/^[\s]*[=+@-]|^[\t\r\n]/, m=>"'"+m).replace(/"/g, '""')}"`).join(',')).join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="auditoria.csv"');
  await db.execute({sql:"INSERT INTO audit(company_id,user_id,action,entity,payload) VALUES(?,?,'export','audit',?)",args:[req.user.cid,req.user.uid,JSON.stringify({count:rows.length})]});
  res.send(header + body);
});

// R10.6: aggregate audit, only for the authenticated company and administrator.
let foundationBusy=false;
r.get('/foundation',async(req,res)=>{
 res.set('Cache-Control','no-store');
 if(!validYear(req.query.year))return res.status(400).json({error:'Selecciona un año válido.'});
 if(foundationBusy)return res.status(429).json({error:'Hay una auditoría en curso. Intenta nuevamente.'});
 foundationBusy=true;
 try{const report=await foundationAudit(db,req.user.cid,req.query.year,{encryption:keyAvailable(),secureCookie:cookieOptions.secure,remoteStorage:!!(process.env.TURSO_DATABASE_URL&&process.env.TURSO_AUTH_TOKEN)});res.json(report);}
 catch(e){console.error('[foundation audit]',e.name||'Error');res.status(503).json({error:'No se pudo completar la auditoría. No se emite un resultado parcial como aprobado.'});}
 finally{foundationBusy=false;}
});

// R10.8: diagnostics scoped to the authenticated tenant; seals require sensitive access.
let recoveryBusy=false;
const recoveryGuard=(req,res,next)=>req.user.mfa&&req.user.payrollUntil>Date.now()?next():res.status(403).json({error:'Desbloquea Seguridad con contraseña y un código nuevo.'});
r.get('/recovery/status',async(req,res)=>{try{res.json(await diagnostics(db,Number(req.user.cid)));}catch{res.status(503).json({error:'No se pudo verificar la conexión a la base de datos.'});}});
async function recoverySeal(req,res,verify=false){const key=auditKey();if(!key)return res.status(503).json({error:'Configura SISFIA_AUDIT_KEY independiente en el servidor.'});if(recoveryBusy)return res.status(429).json({error:'Ya hay una verificación en curso.'});recoveryBusy=true;try{res.json(verify?await verifyCheckpoint(db,Number(req.user.cid),req.body,key):await checkpoint(db,Number(req.user.cid),key));}catch{res.status(422).json({error:'No se pudo verificar la evidencia: revisa formato, clave, empresa o límite de 50 000 eventos.'});}finally{recoveryBusy=false;}}
r.get('/recovery/checkpoint',recoveryGuard,async(req,res)=>recoverySeal(req,res));
r.post('/recovery/verify',recoveryGuard,async(req,res)=>recoverySeal(req,res,true));

export default r;