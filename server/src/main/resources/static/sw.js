const shell='exhibition-shell-v2';
const media='exhibition-media-v1';
const three='/webjars/three/0.162.0/';
const paths=['/stand.html','/museum.css','/stand.js','/ui.js','/viewer.js',
    three+'build/three.module.js',three+'examples/jsm/loaders/GLTFLoader.js',
    three+'examples/jsm/utils/BufferGeometryUtils.js',three+'examples/jsm/controls/OrbitControls.js'];
self.addEventListener('install',event=>event.waitUntil((async()=>{
    const cache=await caches.open(shell);
    await cache.addAll(paths.map(path=>new Request(path,{cache:'reload'})));
    await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
    for(const key of await caches.keys()) if(key.startsWith('exhibition-shell-') && key!==shell) await caches.delete(key);
    await self.clients.claim();
})()));
async function mediaResponse(request) {
    const cached=await (await caches.open(media)).match(request.url);
    if(!cached) return fetch(request);
    const range=request.headers.get('Range');
    if(!range) return cached;
    const blob=await cached.blob();
    const match=/^bytes=(\d*)-(\d*)$/.exec(range);
    if(!match) return new Response(null,{status:416});
    const start=match[1] ? Number(match[1]) : Math.max(0,blob.size-Number(match[2]));
    const end=match[1] && match[2] ? Math.min(Number(match[2]),blob.size-1) : blob.size-1;
    if(start>end || start>=blob.size) return new Response(null,{status:416});
    return new Response(blob.slice(start,end+1),{status:206,headers:{'Content-Range':'bytes '+start+'-'+end+'/'+blob.size,
        'Content-Type':blob.type,'Accept-Ranges':'bytes','Content-Length':String(end-start+1)}});
}
self.addEventListener('fetch',event=>{
    const url=new URL(event.request.url);
    if(event.request.method!=='GET' || url.origin!==self.location.origin) return;
    if(paths.includes(url.pathname)) event.respondWith(caches.open(shell).then(async c=>(await c.match(url.pathname)) || fetch(event.request)));
    else if(url.pathname.startsWith('/specimens/') || url.pathname.startsWith('/media/')) event.respondWith(mediaResponse(event.request));
});
