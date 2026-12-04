const CACHE='ctrl-ops-v6.2.0-pilot-ux-r103';
const ASSETS=['/','/index.html','/app.js','/app-core.js','/session-ui.js','/finance-core.js','/finance-ui.js','/intelligence-ui.js','/plantilla-eecc.csv','/budget-ui.js','/reference-ui.js','/flow-ui.js','/treasury-ui.js','/payroll-ui.js','/erp-ui.js','/navigation.js','/daily-ui.js','/icons/sisfia-product.png','/icons/adn-lasallista.png','/icons/sisfia-mark.png','/icons/sisfia-logo-full.png','/favicon.ico','/icons/icon-32.png','/styles.css','/enterprise.css','/enterprise-ui.js','/business-ui.js','/business.css','/sisfia-ux.css','/sisfia-experience.css','/sisfia-r4.css','/sisfia-r4.js','/sisfia-r5.css','/sisfia-r5.js','/sisfia-r6.css','/sisfia-r6.js','/sisfia-r7.css','/sisfia-r7.js','/sisfia-r8.css','/sisfia-r8.js','/sisfia-r9.css','/sisfia-r9.js','/sisfia-r10.css','/sisfia-r10.js','/sisfia-r101.css','/sisfia-r101.js','/sisfia-r102.css','/sisfia-r102-core.js','/sisfia-r102.js','/sisfia-r103.css','/sisfia-r103.js','/icons/sisfia-logo-hq.png','/icons/sisfia-symbol-hq.png','/manifest.webmanifest','/icons/icon-192.png','/icons/icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('ctrl-ops-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin)return;
 if(u.pathname.startsWith('/api/'))return;
 if(!ASSETS.includes(u.pathname)&&e.request.mode!=='navigate')return;
 e.respondWith(fetch(e.request).then(r=>{if(r.ok){const copy=r.clone();e.waitUntil(caches.open(CACHE).then(c=>c.put(e.request.mode==='navigate'?'/':e.request,copy)));}return r;}).catch(async()=>await caches.match(e.request.mode==='navigate'?'/':e.request)||new Response('Sin conexión',{status:503})));
});
