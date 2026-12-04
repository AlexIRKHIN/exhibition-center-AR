export function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key,value] of Object.entries(attrs)) {
        if (key.startsWith('on')) node.addEventListener(key.slice(2),value);
        else if (value !== undefined && value !== null) node.setAttribute(key,value);
    }
    node.append(...children);
    return node;
}
export async function api(url, options = {}) {
    const response = await fetch(url,{cache:'no-store',...options});
    if (!response.ok) {
        const body = await response.json().catch(()=>({}));
        throw new Error(body.message || ('Ошибка запроса ('+response.status+')'));
    }
    const text = await response.text();
    return text ? JSON.parse(text) : null;
}
export const post = (url,body,headers={}) => api(url,{method:'POST',
    headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
export function table(headings, rows) {
    return el('div',{class:'scroll'},el('table',{},
        el('thead',{},el('tr',{},...headings.map(t=>el('th',{},t)))),
        el('tbody',{},...rows.map(row=>el('tr',{},...row.map(t=>el('td',{},String(t??'—'))))))));
}
export function localTime(value) {
    return value ? new Date(value).toLocaleString('ru-RU') : '—';
}
