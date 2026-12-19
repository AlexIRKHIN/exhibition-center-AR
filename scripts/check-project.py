"""Сквозная проверка API на отдельной учебной базе. Python 3, без зависимостей."""
import concurrent.futures
import json
import sys
import uuid
from datetime import datetime, timezone, timedelta
from http.cookiejar import CookieJar
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import build_opener, HTTPCookieProcessor, Request

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:18080'


class Client:
    def __init__(self):
        self.http = build_opener(HTTPCookieProcessor(CookieJar()))
        self.csrf = ''

    def request(self, path, body=None, mime='application/json', expected=200):
        if body is not None and not isinstance(body, bytes):
            body = json.dumps(body).encode()
        headers = {'Content-Type': mime}
        if self.csrf:
            headers['X-CSRF-TOKEN'] = self.csrf
        try:
            response = self.http.open(Request(BASE + path, body, headers), timeout=20)
        except HTTPError as error:
            response = error
        with response:
            data = response.read()
            assert response.status == expected, (path, response.status, data[:500])
            if data and 'application/json' in response.headers.get('Content-Type', ''):
                return json.loads(data)
            return data

    def login(self, name, password):
        token = self.request('/api/login-token')['token']
        self.request('/login', urlencode(dict(username=name, password=password, _csrf=token)).encode(),
                     'application/x-www-form-urlencoded')
        who = self.request('/api/staff/session')
        assert who['login'] == name
        self.csrf = who['csrf']


def check(label, actual, expected):
    assert actual == expected, (label, actual, expected)
    print('PASS', label, '=>', actual)


def main():
    admin, tech, visitor = Client(), Client(), Client()
    visitor.request('/api/staff/catalog', expected=401)
    admin.login('curator', 'museum-demo')
    tech.login('tech', 'stand-demo')
    create = dict(exhibition=1, title='Контрольный образец', inventory='QA-' + uuid.uuid4().hex)
    tech.request('/api/manage/exhibits', create, expected=403)
    exhibit = admin.request('/api/manage/exhibits', create)
    admin.request('/api/manage/exhibits', create, expected=409)
    path = '/api/manage/exhibits/' + str(exhibit)
    print('PASS Вход, права и уникальный инвентарный номер')

    def draft(base, text, file=None, revision=0, expected=200):
        boundary = uuid.uuid4().hex
        chunks = []
        for field, value in dict(base=base, revision=revision, description=text).items():
            chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"\r\n\r\n{value}\r\n'.encode())
        if file:
            name, data = file
            chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="files"; filename="{name}"\r\n\r\n'.encode()+data+b'\r\n')
        chunks.append(f'--{boundary}--\r\n'.encode())
        return admin.request(path+'/draft', b''.join(chunks), 'multipart/form-data; boundary='+boundary, expected)

    draft(0, 'Ошибка файла', ('invalid.png',b'broken'), expected=400)
    image = (Path(__file__).resolve().parents[1] / 'server/src/main/resources/static/specimens/amethyst.jpg').read_bytes()
    first = draft(0, 'Первая версия', ('sample.jpg',image))
    sync = '/api/stands/ST-01/sync'
    admin.request(path+'/stands/ST-01', dict(placed=True, order=7))
    plan = visitor.request(sync,{})
    check('Черновик скрыт', exhibit in plan['order'], False)
    admin.request(path+'/publish', dict(version=first, revision=1))
    initial = visitor.request(sync,{})
    card = next(c for c in initial['cards'] if c['id']==exhibit)
    check('Загрузка опубликованного медиа', visitor.request(card['media'][0]['url'])==image, True)
    manifest = {c['id']:c['number'] for c in initial['cards']}
    ack = sync+'/'+str(initial['session'])+'/applied'
    visitor.request(ack, {}, expected=409)
    visitor.request(ack,manifest)
    check('Стенд подтвердил версии', next(s['state'] for s in tech.request('/api/staff/monitor') if s['stand']['id']=='ST-01'), 'CURRENT')

    viewed = datetime.now(timezone.utc).replace(tzinfo=None)
    second = draft(first,'Вторая версия')
    draft(second, 'Устаревший редактор', revision=0, expected=409)
    admin.request(path+'/publish',dict(version=second,revision=1))
    check('После публикации до подтверждения', next(s['state'] for s in tech.request('/api/staff/monitor') if s['stand']['id']=='ST-01'), 'STALE')
    updated = visitor.request(sync,manifest)
    check('Изменённая версия', exhibit in updated['plan']['toUpdate'],True)
    check('Медиа унаследовано',next(c for c in updated['cards'] if c['id']==exhibit)['media'],card['media'])

    endpoint='/api/stands/ST-01/events'
    event=dict(id=uuid.uuid4().hex,exhibit=exhibit,kind='OPEN',started=viewed.isoformat(),seconds=12,version=1)
    def deliver(_):
        return Client().request(endpoint,[event])[0]['result']
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        check('Параллельная доставка одного события', sorted(pool.map(deliver,range(2))),['ACCEPTED','DUPLICATE'])
    cases=[(dict(seconds=0),'BAD_DURATION'),(dict(kind='MISSING'),'BAD_TYPE'),
           (dict(started=(viewed+timedelta(days=2)).isoformat(),version=2),'FUTURE_TIME'),
           (dict(version=2),'VERSION_MISMATCH'),(dict(id=' '),'BAD_FORMAT')]
    records=[dict(event, **({'id':uuid.uuid4().hex}|changes)) for changes,_ in cases]
    check('Ошибочные данные', [r['result'] for r in visitor.request(endpoint,records)],[reason for _,reason in cases])
    report=tech.request('/api/staff/statistics')
    row=next(r for r in report['ranking'] if r['id']==exhibit)
    check('Число, сумма, среднее', [row['count'],row['total'],row['average']],[1,12,12])
    check('Запоздавшее событие сохранило версию',next(r['version'] for r in report['recent'] if r['id']==event['id']),1)

    admin.request(path+'/withdraw',dict(version=second))
    removed=visitor.request(sync,manifest)
    check('Снятие публикации', exhibit in removed['plan']['toDelete'],True)
    obsolete=visitor.request(sync,manifest | {exhibit:999})
    check('DELETE с неизвестной версией из манифеста', exhibit in obsolete['plan']['toDelete'],True)
    admin.request(path+'/stands/ST-01',dict(placed=False,order=7))
    check('История публикаций сохранена',len([v for v in tech.request('/api/staff/catalog')['versions'] if v['exhibit_id']==exhibit]),2)


if __name__ == '__main__':
    main()
