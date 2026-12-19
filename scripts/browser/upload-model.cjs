const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {createHash, randomUUID} = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

async function capture(locator, name) {
    if (!process.env.EVIDENCE_DIR) return;
    await fs.mkdir(process.env.EVIDENCE_DIR, {recursive: true});
    await locator.screenshot({path: path.join(process.env.EVIDENCE_DIR, name + '.png')});
}

async function run() {
    const baseURL = process.env.EXHIBITION_URL || 'http://localhost:18080';
    const fixture = path.join(__dirname, 'fixtures', 'fluorite.glb');
    const bytes = await fs.readFile(fixture);
    const digest = createHash('sha256').update(bytes).digest('hex');
    const browser = await chromium.launch({executablePath: process.env.CHROME_PATH || undefined,
        args: ['--enable-unsafe-swiftshader']});
    try {
        const options = {baseURL, locale: 'ru-RU', viewport: {width: 1320, height: 980}};
        const admin = await (await browser.newContext(options)).newPage();
        const stand = await (await browser.newContext(options)).newPage();
        await admin.goto('/curator.html');
        await admin.getByLabel('Логин').fill('curator');
        await admin.getByLabel('Пароль').fill('museum-demo');
        await admin.getByRole('button', {name: 'Войти'}).click();
        const add = admin.getByRole('button', {name: 'Добавить экспонат'});
        await add.waitFor();
        const number = 1 + await admin.getByRole('button', {name: /^Флюорит · образец /}).count();
        const title = 'Флюорит · образец ' + number;
        await add.click();
        await admin.getByLabel('Название').fill(title);
        await admin.getByLabel('Инвентарный номер').fill('FL-' + randomUUID().slice(0, 8));
        await admin.getByRole('button', {name: 'Создать карточку'}).click();
        await admin.getByLabel('Описание карточки').fill('Группа октаэдрических кристаллов флюорита. Поверните образец, чтобы рассмотреть треугольные грани.');
        await admin.getByLabel('Добавить медиафайлы').setInputFiles(fixture);
        await admin.getByRole('button', {name: 'Сохранить черновик'}).click();
        await admin.getByText('Медиа: fluorite.glb', {exact: true}).waitFor();
        const placement = admin.locator('.bar').filter({has: admin.getByLabel('Порядок на ST-01')});
        await placement.getByRole('button', {name: 'Разместить'}).click();
        await admin.getByText('Размещение сохранено.').waitFor();
        await stand.goto('/stand.html?id=ST-01');
        await stand.getByText(/^Синхронизировано/).waitFor();
        const tile = stand.locator('article').filter({has: stand.getByRole('heading', {name: title, exact: true})});
        assert.equal(await tile.count(), 0, 'Черновик появился на стенде');
        await admin.getByRole('button', {name: 'Опубликовать версию 1'}).click();
        await admin.getByText('Версия опубликована.').waitFor();
        await capture(admin.locator('article.panel'), '01-publication');

        await stand.getByRole('button', {name: 'Синхронизировать'}).click();
        await tile.waitFor();
        // Повторный запуск может использовать GLB, уже загруженный для другой карточки.
        const cached = await stand.evaluate(async url => {
            const file = await caches.match(url);
            return Array.from(new Uint8Array(await file.arrayBuffer()));
        }, '/media/' + digest + '.glb');
        assert.deepEqual(Buffer.from(cached), bytes, 'Полученный GLB отличается от загруженного');
        await tile.getByRole('button', {name: 'Открыть карточку'}).click();
        await stand.getByRole('button', {name: 'Рассмотреть 3D-модель'}).click();
        await stand.getByText('Поворачивайте модель мышью или пальцем.').waitFor();
        const canvas = stand.locator('dialog canvas');
        const before = await canvas.screenshot();
        const box = await canvas.boundingBox();
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        await stand.mouse.move(x, y);
        await stand.mouse.down();
        await stand.mouse.move(x + box.width / 5, y + 20, {steps: 12});
        await stand.mouse.up();
        assert.notDeepEqual(await canvas.screenshot(), before, 'Изображение при повороте не изменилось');
        await capture(stand.locator('dialog'), '02-model');
        const delivery = stand.waitForResponse(r => r.url().endsWith('/ST-01/events') && r.request().method() === 'POST');
        await stand.getByRole('button', {name: 'Закрыть', exact: true}).click();
        const response = await delivery;
        const sent = response.request().postDataJSON();
        const visits = sent.filter(v => v.kind === 'MODEL_3D');
        assert.equal(visits.length, 1);
        const [visit] = visits;
        assert.equal(visit.version, 1);
        assert.ok(visit.seconds >= 1);
        assert.ok((await response.json()).some(r => r.id === visit.id && r.result === 'ACCEPTED'));
        await admin.getByRole('button', {name: 'Статистика', exact: true}).click();
        const event = admin.locator('tr').filter({hasText: title}).filter({hasText: 'MODEL_3D'});
        await event.waitFor();
        const cells = await event.locator('td').allTextContents();
        assert.deepEqual(cells.slice(0, 4), ['ST-01', title, '1', 'MODEL_3D']);
        assert.equal(Number(cells[5]), visit.seconds);
        await capture(admin.locator('#content'), '03-statistics');
        console.log('PASS', title, '· fluorite.glb ·', bytes.length, 'байт · поворот · ST-01 · версия 1 · MODEL_3D ·', visit.seconds, 'с');

        await admin.getByRole('button', {name: 'Каталог'}).click();
        const second = path.join(__dirname, '../../server/src/main/resources/static/specimens/pyrite.gltf');
        await admin.getByLabel('Добавить медиафайлы').setInputFiles(second);
        await admin.getByRole('button', {name: 'Сохранить черновик'}).click();
        await admin.getByRole('button', {name: 'Опубликовать версию 2'}).click();
        await admin.getByText('Версия опубликована.').waitFor();
        await stand.getByRole('button', {name: 'Синхронизировать'}).click();
        await tile.getByText('Версия 2').waitFor();
        await tile.getByRole('button', {name: 'Открыть карточку'}).click();
        const models = stand.getByRole('button', {name: /Рассмотреть 3D-модель/});
        assert.equal(await models.count(), 2);
        assert.match(await models.nth(0).innerText(), /fluorite\.glb/);
        assert.match(await models.nth(1).innerText(), /pyrite\.gltf/);
        async function selectModel(index) {
            const button = models.nth(index);
            await button.click();
            await button.locator('xpath=following-sibling::*[1]//canvas').waitFor();
            assert.equal(await canvas.count(), 1);
            assert.ok(await button.isDisabled());
            assert.ok(await models.nth(1 - index).isEnabled(), 'Нельзя вернуться к другой модели');
            return createHash('sha256').update(await canvas.screenshot()).digest('hex');
        }
        const firstView = await selectModel(0);
        assert.notEqual(await selectModel(1), firstView);
        assert.equal(await selectModel(0), firstView);
        await stand.getByRole('button', {name: 'Закрыть', exact: true}).click();
        console.log('PASS', title, '· версия 2 · GLB → glTF → GLB без закрытия карточки');
    } finally {
        await browser.close();
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
