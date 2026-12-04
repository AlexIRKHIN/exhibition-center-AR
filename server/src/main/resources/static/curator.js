import {api,post,el,table,localTime} from './ui.js';

const content=document.querySelector('#content');
const status=document.querySelector('#status');
const session=await api('/api/staff/session');
document.querySelector('#user').textContent=session.login;
document.querySelector('[name=_csrf]').value=session.csrf;
const headers={'X-CSRF-TOKEN':session.csrf};
let tab='catalog', selected, generation=0;

function message(text,error=false) {
    status.textContent=text; status.classList.toggle('error',error);
}
function action(label,fn,secondary=false) {
    return el('button',{type:'button',class:secondary?'secondary':'',onclick:async event=>{
        const button=event.currentTarget; button.disabled=true;
        try {await fn()} catch(e){message(e.message,true)} finally {button.disabled=false}
    }},label);
}
function inputLabel(text,input) {return el('label',{},text,input)}
async function saved(messageText){
    await show(tab);
    message(messageText);
}
function catalogView(data) {
    const aside=el('aside',{'aria-label':'Экспонаты'});
    const detail=el('article',{class:'panel'});
    const active=data.exhibits.find(e=>e.id===selected) || data.exhibits[0];
    selected=active?.id;
    for(const exhibit of data.exhibits){
        aside.append(action(exhibit.title,()=>{selected=exhibit.id;return show('catalog')},exhibit.id!==selected));
    }
    if(session.canEdit) aside.append(action('Добавить экспонат',()=>newExhibit(detail,data),true));
    if(active) editView(detail,data,active);
    return el('div',{class:'workspace'},aside,detail);
}
function newExhibit(panel,data){
    const select=el('select',{},...data.exhibitions.map(e=>el('option',{value:e.id},e.title)));
    const title=el('input',{required:''}), inventory=el('input',{required:''});
    panel.replaceChildren(el('h2',{},'Новый экспонат'),inputLabel('Выставка',select),inputLabel('Название',title),
        inputLabel('Инвентарный номер',inventory),action('Создать карточку',async()=>{
            selected=await post('/api/manage/exhibits',{exhibition:Number(select.value),title:title.value,inventory:inventory.value},headers);
            await saved('Экспонат создан. Подготовьте первую версию.');
        }));
}
function editView(panel,data,exhibit){
    const versions=data.versions.filter(v=>v.exhibit_id===exhibit.id);
    const draft=versions.find(v=>!v.starts);
    const live=versions.find(v=>v.starts && !v.ends);
    const latest=versions[0];
    const path='/api/manage/exhibits/'+exhibit.id;
    panel.append(el('small',{},exhibit.inventory),el('h2',{},exhibit.title));
    if(session.canEdit){
        const desc=el('textarea',{maxlength:12000},latest?.description || '');
        const files=el('input',{type:'file',multiple:'',accept:'.png,.jpg,.jpeg,.webp,.mp4,.webm,.gltf,.glb'});
        const clear=el('input',{type:'checkbox'});
        panel.append(inputLabel('Описание карточки',desc),inputLabel('Добавить медиафайлы',files),
            el('small',{},'Изображения, видео или автономная модель glTF / GLB. До 16 МБ на файл.'),
            el('label',{},clear,' Заменить прежние медиафайлы'));
        const buttons=el('div',{class:'actions'});
        buttons.append(action('Сохранить черновик',async()=>{
            const form=new FormData();
            form.set('description',desc.value); form.set('base',latest?.id ?? 0);
            form.set('revision',latest?.revision ?? 0); form.set('clearMedia',clear.checked);
            for(const f of files.files) form.append('files',f);
            await api(path+'/draft',{method:'POST',headers,body:form});
            await saved('Черновик сохранён.');
        }));
        if(draft){
            const publish=action('Опубликовать версию '+draft.number,async()=>{
                await post(path+'/publish',{version:draft.id,revision:draft.revision},headers);
                await saved('Версия опубликована.');
            });
            for(const field of [desc,files,clear]) field.addEventListener('input',()=>{
                publish.disabled=true; message('Сохраните изменения перед публикацией.');
            });
            buttons.append(publish);
        }
        if(live) buttons.append(action('Снять публикацию',async()=>{
            if(!confirm('Снять действующую публикацию со стендов?')) return;
            await post(path+'/withdraw',{version:live.id},headers);await saved('Публикация снята.');
        },true));
        panel.append(buttons);
    } else panel.append(el('p',{},latest?.description || 'Описание ещё не добавлено.'));
    if(latest){
        const names=data.media.filter(m=>m.version_id===latest.id).map(m=>m.name);
        panel.append(el('p',{class:'muted'},'Медиа: '+(names.join(', ') || 'нет')));
    }
    panel.append(el('section',{class:'section'},el('h3',{},'История версий'),table(
        ['Версия','Состояние','Автор','Начало','Окончание'],
        versions.map(v=>[v.number,!v.starts?'Черновик':v.ends?'Архив':'Опубликована',v.author,localTime(v.starts),localTime(v.ends)]))));
    const places=el('section',{class:'section'},el('h3',{},'Размещение на стендах'));
    for(const stand of data.stands){
        const placement=data.placements.find(p=>p.exhibit_id===exhibit.id && p.stand_id===stand.id);
        const row=el('div',{class:'bar'},el('span',{},stand.id+' · '+stand.name+' — '+(placement?'размещён':'не размещён')));
        if(session.canEdit){
            const order=el('input',{type:'number',min:0,value:placement?.display_order ?? exhibit.id,'aria-label':'Порядок на '+stand.id,style:'width:5em'});
            const save=async placed=>{
                await post(path+'/stands/'+stand.id,{placed,order:Number(order.value)},headers);
                await saved('Размещение сохранено.');
            };
            row.append(el('div',{class:'actions'},order,action(placement?'Сохранить порядок':'Разместить',()=>save(true),true)));
            if(placement) row.lastChild.append(action('Снять',()=>save(false),true));
        }
        places.append(row);
    }
    panel.append(places);
}
function monitorView(rows){
    const states={UNKNOWN:'Нет подтверждения',STALE:'Требуется обновление',CURRENT:'Актуален'};
    return el('div',{},el('div',{class:'bar'},el('h2',{},'Состояние стендов'),action('Обновить',()=>show(tab),true)),
        table(['Стенд','Состояние','Последнее подтверждение','Экспонат → версия'],rows.map(r=>[
            r.stand.id+' · '+r.stand.name,states[r.state],localTime(r.session?.applied),
            Object.entries(r.manifest || {}).map(([id,v])=>id+' → '+v).join(', ') || '—'])));
}
function statisticsView(report){
    return el('div',{},el('div',{class:'bar'},el('h2',{},'Посещаемость экспонатов'),action('Обновить',()=>show(tab),true)),
        table(['Экспонат','Обращения','Всего, с','Среднее, с'],report.ranking.map(r=>[r.title,r.count,r.total,r.average.toFixed(1)])),
        el('section',{class:'section'},el('h3',{},'Без обращений'),el('p',{},report.unrequested.map(r=>r.title).join(', ') || 'Нет')),
        el('h3',{},'Последние события'),table(['Стенд','Экспонат','Версия','Действие','Начало','Время, с'],
            report.recent.map(r=>[r.stand_id,r.title,r.version,r.kind,localTime(r.started),r.duration_sec])));
}
async function show(next){
    tab=next;
    const token=++generation;
    document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-selected',b.dataset.tab===tab));
    message('');
    try{
        const data=await api('/api/staff/'+tab);
        if(token!==generation) return;
        content.replaceChildren(({catalog:catalogView,monitor:monitorView,statistics:statisticsView})[tab](data));
    } catch(e){message(e.message,true)}
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>show(b.dataset.tab));
await show(tab);
