import express from 'express';
import {db} from '../db.js';
import {authRequired,roleRequired} from '../auth.js';
import {addDoc,voidDoc,addObligation,completeObligation,report} from '../tax-r11.js';
const r=express.Router();r.use(authRequired,roleRequired('admin'));
const mfa=(req,res,next)=>req.user.mfa?next():res.status(403).json({error:'Inicia sesión con MFA para consultar el registro tributario.'});
const critical=(req,res,next)=>req.user.mfa&&req.user.payrollUntil>Date.now()?next():res.status(403).json({error:'Desbloquea Seguridad con contraseña y TOTP antes de modificar el registro.'});
async function run(res,fn,write=false){let tx;try{tx=await db.transaction(write?'write':'read');const result=await fn(tx);await tx.commit();res.json(result);}catch(e){if(tx)try{await tx.rollback()}catch{};if([400,409].includes(e.status))return res.status(e.status).json({error:e.message});if(String(e.message).includes('UNIQUE constraint'))return res.status(409).json({error:'Registro duplicado'});throw e;}finally{tx?.close();}}
r.get('/report',mfa,async(req,res)=>run(res,tx=>report(tx,req.user.cid,req.query.month)));
r.post('/documents',critical,async(req,res)=>run(res,tx=>addDoc(tx,req.user,req.body),true));
r.post('/documents/:id/exclude',critical,async(req,res)=>run(res,tx=>voidDoc(tx,req.user,req.params.id,req.body?.reason),true));
r.post('/obligations',critical,async(req,res)=>run(res,tx=>addObligation(tx,req.user,req.body),true));
r.post('/obligations/:id/complete',critical,async(req,res)=>run(res,tx=>completeObligation(tx,req.user,req.params.id,req.body),true));
export default r;
