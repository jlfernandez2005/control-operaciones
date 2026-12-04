/* Session lifecycle. Never store credentials or financial data in browser storage. */
(function(global){
'use strict';
const nativeFetch=global.fetch.bind(global), key='sisfia-signout', reasons=['expired','logout','logout-unconfirmed'];
let active=false,ending=false,deadline=0,timer=null,epoch=0;
const doc=global.document;
function marker(){try{const value=global.sessionStorage.getItem(key);if(reasons.includes(value))return value;}catch{}const q=new URL(global.location.href).searchParams.get('session');return reasons.includes(q)?q:null;}
function clearMarker(){try{global.sessionStorage.removeItem(key);}catch{}const url=new URL(global.location.href);if(url.searchParams.has('session')){url.searchParams.delete('session');global.history.replaceState(null,'',url.pathname+url.search+url.hash);}}
function lock(){if(ending)return false;ending=true;active=false;epoch++;global.EnterpriseUI?.clear();global.BusinessUI?.clear();global.clearTimeout(timer);doc.documentElement.classList.add('sisfia-session-ending');for(const d of doc.querySelectorAll('dialog[open]')){try{d.close();}catch{}}return true;}
function redirect(reason){try{global.sessionStorage.setItem(key,reason);}catch{}global.location.replace('/?session='+encodeURIComponent(reason));}
function expire(){if(lock())redirect('expired');}
function check(){if(active&&!ending&&deadline&&Date.now()>=deadline)expire();}
function schedule(){global.clearTimeout(timer);if(active&&deadline)timer=global.setTimeout(check,Math.max(0,deadline-Date.now()));}
function update(res){const raw=res.headers.get('X-SISFIA-Session-Remaining');if(raw===null)return;const ms=Number(raw);if(!Number.isFinite(ms)||ms<0||ms>30*60_000)return;deadline=Math.max(deadline,Date.now()+ms);schedule();}
global.fetch=async function(input,opts){
 const url=new URL(typeof input==='string'||input instanceof URL?String(input):input.url,global.location.href);
 const api=url.origin===global.location.origin&&url.pathname.startsWith('/api/');
 if(!api)return nativeFetch(input,opts);
 const login=url.pathname==='/api/auth/login',me=url.pathname==='/api/auth/me',version=epoch;
 if(ending)throw new Error('Sesión finalizada. Inicia sesión nuevamente.');
 check();if(ending)throw new Error('Sesión vencida. Inicia sesión nuevamente.');
 const res=await nativeFetch(input,opts);
 if(ending||version!==epoch)return res;
 if(login){if(res.ok){epoch++;active=true;deadline=0;clearMarker();update(res);}return res;}
 if(me&&res.ok)active=true;
 if(res.status===401&&active){expire();return res;}
 if(active)update(res);
 return res;
};
async function logout(){if(!lock())return;let confirmed=false;const controller=new AbortController(),timeout=global.setTimeout(()=>controller.abort(),5000);try{const r=await nativeFetch('/api/auth/logout',{method:'POST',credentials:'include',cache:'no-store',headers:{'Content-Type':'application/json'},body:'{}',signal:controller.signal});confirmed=r.ok||r.status===401;}catch{}finally{global.clearTimeout(timeout);redirect(confirmed?'logout':'logout-unconfirmed');}}
doc.addEventListener('visibilitychange',check);global.addEventListener('focus',check);global.addEventListener('pageshow',check);
global.SessionUI={logout,marker,check};
})(window);
