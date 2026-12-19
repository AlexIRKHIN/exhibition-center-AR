import {api,post,el} from './ui.js';

const $=id=>document.getElementById(id);
const stand=new URLSearchParams(location.search).get('id') || 'ST-01';
const key='exhibition:'+stand+':';
const endpoint='/api/stands/'+encodeURIComponent(stand);
const read=()=>JSON.parse(localStorage.getItem(key+'catalog') || '{"cards":{},"order":[]}');
const manifest=state=>Object.fromEntries(Object.values(state.cards).map(c=>[c.id,c.number]));
const queueKeys=()=>Object.keys(localStorage).filter(k=>k.startsWith(key+'event:'));
let active,card,releaseViewer,busy=false;
let shellReady;
$('standId').textContent=stand;

function notice(text,error=false) {
    $('status').textContent=text;
    $('status').classList.toggle('error',error);
}
function render() {
    const state=read();
    $('title').textContent=state.info?.name || 'Экспозиция';
    $('hall').textContent=state.info?.hall || '';
    const cards=state.order.map(id=>state.cards[id]).filter(Boolean);
    $('cards').replaceChildren(...cards.map(c=>{
        const tile=el('article',{class:'tile'});
        const cover=c.media.find(m=>m.kind==='IMAGE');
        if(cover) tile.append(el('img',{src:cover.url,alt:c.title}));
        tile.append(el('small',{},'Версия '+c.number),el('h3',{},c.title),
            el('button',{onclick:()=>openCard(c)},'Открыть карточку'));
        return tile;
    }));
    if(!cards.length) $('cards').textContent=state.info ? 'На стенде пока нет опубликованных экспонатов.' : 'Загружаем экспозицию…';
}
async function sendQueue() {
    const keys=queueKeys().slice(0,250);
    if(!keys.length) return;
    const batch=keys.map(k=>JSON.parse(localStorage.getItem(k)));
    const outcomes=await post(endpoint+'/events',batch);
    const rejected=[];
    for(const item of outcomes){
        localStorage.removeItem(key+'event:'+item.id);
        if(!['ACCEPTED','DUPLICATE'].includes(item.result)) rejected.push(item.result);
    }
    $('delivery').textContent=rejected.length ? 'Отклонены события: '+rejected.join(', ') : 'События переданы. В очереди: '+queueKeys().length;
}
async function synchronize() {
    if(busy) return;
    busy=true; $('sync').disabled=true;
    try {
        await shellReady;
        await navigator.locks.request(key+'sync',async()=>{
            const previous=read();
            const info=(await api('/api/stands')).find(s=>s.id===stand);
            if(!info) throw new Error('Стенд не найден');
            const data=await post(endpoint+'/sync',manifest(previous));
            const cards={...previous.cards};
            const cache=await caches.open('exhibition-media-v1');
            for(const item of data.cards) {
                for(const asset of item.media) {
                    if(!await cache.match(asset.url)) await cache.add(asset.url);
                }
                cards[item.id]=item;
            }
            for(const id of data.plan.toDelete) delete cards[id];
            const state={info,cards,order:data.order};
            localStorage.setItem(key+'catalog',JSON.stringify(state));
            render();
            await post(endpoint+'/sync/'+data.session+'/applied',manifest(state));
            notice('Синхронизировано · '+new Date().toLocaleTimeString('ru-RU'));
            await sendQueue();
        });
    } catch(error) {
        const offline=!navigator.onLine || error instanceof TypeError;
        notice((offline ? 'Автономный режим. ' : error.message+'. ')+
            (read().info ? 'Показана последняя сохранённая экспозиция.' : 'Для первого запуска нужна связь с сервером.'),true);
        $('delivery').textContent='Событий в очереди: '+queueKeys().length;
    } finally {busy=false; $('sync').disabled=false}
}

function finish() {
    if(!active) return;
    const seconds=Math.max(1,Math.round((Date.now()-active.at)/1000));
    // Продолжительный просмотр делится на допустимые ядром интервалы.
    let remaining=seconds, at=active.at;
    while(remaining>0){
        const part=Math.min(remaining,3600);
        const id=crypto.randomUUID();
        localStorage.setItem(key+'event:'+id,JSON.stringify({id,exhibit:active.exhibit,version:active.version,
            kind:active.kind,started:new Date(at).toISOString().slice(0,-1),seconds:part}));
        at+=part*1000; remaining-=part;
    }
    active=null;
    $('delivery').textContent='Событий в очереди: '+queueKeys().length;
}
function begin(kind) {
    finish();
    active={exhibit:card.id,version:card.number,kind,at:Date.now()};
}
function closeMedia(){
    releaseViewer?.(); releaseViewer=null;
    $('media').querySelectorAll('video').forEach(v=>v.pause());
}
function openCard(value) {
    card=value;
    $('name').textContent=card.title; $('description').textContent=card.description;
    $('version').textContent='Версия '+card.number; $('mediaStatus').textContent='';
    $('media').replaceChildren();
    const multipleModels=card.media.filter(m=>m.kind==='MODEL').length>1;
    let selection=0;
    for(const m of card.media){
        if(m.kind==='IMAGE') $('media').append(el('img',{src:m.url,alt:card.title}));
        if(m.kind==='VIDEO'){
            const video=el('video',{src:m.url,controls:'',preload:'metadata'});
            video.onplay=()=>begin('VIDEO'); video.onpause=()=>{if(active?.kind==='VIDEO')finish()};
            $('media').append(video);
        }
        if(m.kind==='MODEL'){
            const host=el('div',{hidden:''});
            const button=el('button',{class:'secondary',onclick:async()=>{
                const request=++selection;
                const current=()=>request===selection && $('card').open && host.isConnected;
                const reset=()=>{host.hidden=true; button.disabled=false};
                button.disabled=true; host.hidden=false; host.className='viewer';
                try {
                    const {viewModel}=await import('./viewer.js');
                    const dispose=await viewModel(host,m.url);
                    const release=()=>{dispose();reset()};
                    if(!current()){release();return}
                    releaseViewer?.();
                    releaseViewer=release;
                    begin('MODEL_3D');
                    $('mediaStatus').textContent='Поворачивайте модель мышью или пальцем.';
                } catch(error){
                    reset();
                    if(current()) $('mediaStatus').textContent='Не удалось показать 3D-модель: '+error.message;
                }
            }},multipleModels ? 'Рассмотреть 3D-модель: '+m.name : 'Рассмотреть 3D-модель');
            $('media').append(button,host);
        }
    }
    $('card').showModal(); begin('OPEN');
}
$('card').addEventListener('close',()=>{finish();closeMedia();void synchronize()});
$('close').onclick=()=>$('card').close();
$('sync').onclick=synchronize;
window.addEventListener('pagehide',finish);
window.addEventListener('online',synchronize);
window.addEventListener('offline',()=>notice('Автономный режим. Просмотры сохраняются на стенде.',true));
render();
shellReady=(async()=>{
    if(!navigator.serviceWorker || !navigator.locks) throw new Error('Откройте стенд через localhost или HTTPS');
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
})();
void synchronize();
setInterval(()=>{if(!document.hidden && !$('card').open) void synchronize()},30000);
