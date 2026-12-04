const {chromium} = require('playwright');
const assert = require('node:assert/strict');

async function run(){
    const base=process.env.EXHIBITION_URL || 'http://localhost:18080';
    const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined,
        headless:true,args:['--enable-unsafe-swiftshader']});
    const errors=[];
    try {
        const staff=await browser.newContext({baseURL:base});
        const kiosk=await browser.newContext({baseURL:base,viewport:{width:980,height:760}});
        const second=await browser.newContext({baseURL:base,viewport:{width:390,height:844}});
        const admin=await staff.newPage(), stand=await kiosk.newPage(), other=await second.newPage();
        for(const page of [admin,stand,other]) page.on('pageerror',e=>errors.push(e.message));
        await admin.goto('/curator.html');
        await admin.getByLabel('Логин').fill('curator');
        await admin.getByLabel('Пароль').fill('museum-demo');
        await admin.getByRole('button',{name:'Войти'}).click();
        await admin.getByRole('button',{name:'Аметист',exact:true}).click();
        await Promise.all([stand.goto('/stand.html?id=ST-01'),other.goto('/stand.html?id=ST-02')]);
        for(const page of [stand,other]) {
            await page.getByText(/^Синхронизировано/).waitFor();
            await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
        }
        assert.ok(await other.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Горизонтальная прокрутка на телефоне');
        const open=()=>stand.locator('article').filter({has:stand.getByRole('heading',{name:'Аметист'})}).getByRole('button').click();
        await kiosk.setOffline(true);
        await stand.reload();
        await stand.getByText(/Автономный режим/).first().waitFor();
        await open();
        const oldVersion=Number((await stand.locator('#version').textContent()).match(/\d+/)[0]);
        await stand.getByRole('button',{name:'Рассмотреть 3D-модель'}).click();
        await stand.getByText('Поворачивайте модель мышью или пальцем.').waitFor();
        assert.equal(await stand.locator('.viewer canvas').count(),1);
        console.log('PASS Автономная перезагрузка, карточка и WebGL-модель');
        await admin.getByLabel('Описание карточки').fill('Описание для проверки стенда, версия '+(oldVersion+1));
        await admin.getByRole('button',{name:'Сохранить черновик'}).click();
        await admin.getByText('Черновик сохранён.').waitFor();
        await admin.getByRole('button',{name:'Опубликовать версию '+(oldVersion+1)}).click();
        await admin.getByText('Версия опубликована.').waitFor();
        await other.getByRole('button',{name:'Синхронизировать'}).click();
        await other.locator('article').filter({has:other.getByRole('heading',{name:'Аметист'})}).getByText('Версия '+(oldVersion+1)).waitFor();
        await admin.getByRole('button',{name:'Стенды',exact:true}).click();
        await admin.locator('tr').filter({hasText:'ST-01'}).getByText('Требуется обновление').waitFor();
        await admin.locator('tr').filter({hasText:'ST-02'}).getByText('Актуален').waitFor();
        console.log('PASS Два стенда показывают разные подтверждённые версии');
        await stand.getByRole('button',{name:'Закрыть',exact:true}).click();
        await stand.waitForFunction(()=>Object.keys(localStorage).some(k=>k.startsWith('exhibition:ST-01:event:')));
        await kiosk.setOffline(false);
        await stand.getByRole('button',{name:'Синхронизировать'}).click();
        await stand.waitForFunction(()=>Object.keys(localStorage).every(k=>!k.startsWith('exhibition:ST-01:event:')));
        await open();
        assert.equal(await stand.locator('#version').textContent(),'Версия '+(oldVersion+1));
        await admin.getByRole('button',{name:'Статистика',exact:true}).click();
        const row=admin.locator('tr').filter({hasText:'MODEL_3D'}).filter({hasText:'Аметист'}).first();
        await row.waitFor(); assert.equal(await row.locator('td').nth(2).textContent(),String(oldVersion));
        console.log('PASS Доставка офлайн-событий с исходной версией и статистика');
        assert.deepEqual(errors,[]);
    } finally {await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
