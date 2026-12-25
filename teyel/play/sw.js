const VERSION='3843673cbd';const FILES=['./'].concat(["a4-cdb5c251b4.woff2","a8-689f3c608a.woff2","aida-0465eac50e.webp","cotton-dba145cef0.webp","felt-755a2e9b88.webp","herringbone-8a4aebc346.webp","hopsack-fd97b4e032.webp","linen-3f70f2569f.webp","paper-499954a74a.webp","twill-679801611f.webp","wicker-80283e7668.webp","tables-539a601254.js","app-8826002503.js","style-2fa2933367.css"]);const PATIENCE=3000;const OURS='teyel'+new URL(self.registration.scope).pathname;const CACHE=OURS+VERSION;const ART=new URL('../art/',self.registration.scope).href;const PICTURES='teyel-art-';const SHOWN=PICTURES+'1118e2994d';const KEEP=90;self.addEventListener('install',(event)=>{event.waitUntil(caches.open(CACHE)
.then((cache)=>cache.addAll(FILES.map((file)=>new Request(file,{cache:'reload'}))))
.then(()=>self.skipWaiting()));});self.addEventListener('activate',(event)=>{event.waitUntil(caches.keys()
.then((names)=>Promise.all(names.filter((name)=>(name.startsWith(OURS)&&name!==CACHE)||(name.startsWith(PICTURES)&&name!==SHOWN)).map((name)=>caches.delete(name))))
.then(()=>self.clients.claim()));});self.addEventListener('fetch',(event)=>{const{request}=event;if(request.method!=='GET')return;if(request.url.startsWith(ART)){event.respondWith(picture(request));return;}
if(!request.url.startsWith(self.registration.scope))return;event.respondWith(request.mode==='navigate'?page(request):kept(request).then((file)=>file||fetch(request)));});const kept=(what)=>caches.open(CACHE).then((cache)=>cache.match(what));function picture(request){return caches.open(SHOWN).then((cache)=>cache.match(request).then((file)=>file||fetch(request).then((answer)=>{if(answer.ok){cache.put(request,answer.clone())
.then(()=>cache.keys())
.then((keys)=>Promise.all(keys.slice(0,Math.max(0,keys.length-KEEP)).map((key)=>cache.delete(key))))
.catch(()=>{});}
return answer;})));}
function page(request){const fresh=fetch(request).then((answer)=>(answer.ok?answer:Promise.reject(answer.status)));const late=new Promise((resolve,reject)=>{setTimeout(reject,PATIENCE);});return Promise.race([fresh,late]).catch(()=>kept('./').then((file)=>file||fetch(request)));}
