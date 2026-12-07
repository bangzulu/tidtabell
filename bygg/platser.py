"""Platser (som i platsuppslaget bangzulu/typeahead) med linjer, hållplatslägen och SL:s site-id.

Platslistan kommer från typeahead-repots data/places.json: stopområden i GTFS (parent_station) som ligger
nära varandra och heter likadant är redan sammanslagna till en plats, med kommun, trafikslag och alias.
SL:s site-id (för realtidsavgångar och störningar i SL:s öppna API:er) tas från data/sl_sites.json:
siten med samma namn närmast platsen.
"""
import json, math, os, re, unicodedata, urllib.request
from collections import defaultdict
from pathlib import Path

TYPEAHEAD = 'https://raw.githubusercontent.com/bangzulu/typeahead/main/data/'
MODE_BITS = {'metro': 1, 'train': 2, 'tram': 4, 'ferry': 8, 'bus': 16}


def las_json(kalla, namn):
    """Läser data/<namn> från en lokal typeahead-klon (mapp) eller från GitHub."""
    if kalla and Path(kalla, namn).exists():
        return json.loads(Path(kalla, namn).read_text(encoding='utf-8'))
    with urllib.request.urlopen(TYPEAHEAD + namn, timeout=60) as r:
        return json.loads(r.read().decode('utf-8'))


def fold(s):
    s = unicodedata.normalize('NFKD', s.lower()).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()


def km(a, b, c, d):
    r = math.pi / 180
    x = math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(x))


class Platser:
    def __init__(self, kalla=None):
        self.lista = [p for p in las_json(kalla, 'places.json')['places'] if p.get('type', 'stop') == 'stop']
        self.av_omr = {}
        for p in self.lista:
            for i in p.get('ids') or [p['id']]: self.av_omr[i] = p['id']
        siter = defaultdict(list)
        try:
            for s in las_json(kalla, 'sl_sites.json'):
                if s.get('lat') and s.get('lon'): siter[fold(s['name'])].append(s)
        except Exception as e:
            print('  sl_sites.json saknas, inga site-id:', e)
        for p in self.lista:
            nara = sorted((km(p['lat'], p['lon'], s['lat'], s['lon']), s['id']) for s in siter.get(fold(p['name']), []))
            p['site'] = nara[0][1] if nara and nara[0][0] <= 1.0 else None

    def pid(self, omr):
        return self.av_omr.get(omr)


def bygg(platser, ut, linjeposter, feed, trips, routes, stopp, linjeindex):
    """Skriver data/platser/<id>.json och data/sok.json.
    linjeposter: (route_id, riktning, fil, data) för den förvalda perioden av varje linje och riktning."""
    per_plats = defaultdict(dict)
    for route_id, r, fil, d in linjeposter:
        for h in d['hpl']:
            pid = platser.pid(h['id'])
            if not pid or not h['avg']: continue
            nyckel = (d['linje'], r)
            if nyckel not in per_plats[pid]:
                per_plats[pid][nyckel] = {'linje': d['linje'], 'trafikslag': d['trafikslag'], 'typ': d['typ'], 'r': r,
                                         'mot': d['mot'], 'hpl': h['id']}
    # Hållplatslägen och linjerna som stannar vid varje läge
    linje_av_tur = {t: routes[x['route_id']]['route_short_name'] for t, x in trips.items()}
    lagelinjer = defaultdict(set)
    for rad in feed.rader('stop_times.txt'):
        l = linje_av_tur.get(rad['trip_id'])
        if l: lagelinjer[rad['stop_id']].add(l)
    lagen = defaultdict(list)
    for sid, s in stopp.items():
        omr = s['parent_station']
        if sid in lagelinjer and omr and platser.pid(omr):
            lagen[platser.pid(omr)].append({'id': sid, 'namn': s['stop_name'], 'lage': s.get('platform_code') or '',
                                             'lat': round(s['lat'], 6), 'lon': round(s['lon'], 6),
                                             'linjer': sorted(lagelinjer[sid], key=lambda x: (len(x), x))})
    # Närliggande platser (typeahead-fältet links: [namn, meter, trafikslagsbitar, samma station, …]) -> id via namn och läge
    av_namn = defaultdict(list)
    for q in platser.lista:
        if q['id'] in per_plats: av_namn[q['name']].append(q)
    SV = {'metro': 'tunnelbana', 'train': 'pendeltåg', 'tram': 'spårväg', 'ferry': 'båt', 'bus': 'buss'}
    def nara(p):
        ut_ = []
        for l in p.get('links') or []:
            kand = sorted(av_namn.get(l[0], []), key=lambda q: km(p['lat'], p['lon'], q['lat'], q['lon']))
            if kand and kand[0]['id'] != p['id']:
                q = kand[0]
                ut_.append({'id': q['id'], 'namn': q['name'], 'meter': int(l[1]), 'trafikslag': [SV[m] for m in q.get('modes') or [] if m in SV]})
        return ut_
    # Service ur OpenStreetMap (bygg/service.py), räknad inom en radie som täcker platsens lägen
    sv_fil = Path(os.environ.get('SERVICE', 'service.json'))
    sv = json.loads(sv_fil.read_text(encoding='utf-8')) if sv_fil.exists() else None
    rutor = defaultdict(list)
    if sv:
        for k, la, lo in sv['punkter']: rutor[(int(la * 100), int(lo * 50))].append((k, la, lo))
    print('  service:', f"{len(sv['punkter'])} punkter från {sv['hamtad']}" if sv else 'saknas (service.json)')
    def service(p, lagen_):
        if not sv: return None
        r = min(400, max(120, max([1000 * km(p['lat'], p['lon'], l['lat'], l['lon']) + 80 for l in lagen_] or [0])))
        antal = defaultdict(int)
        ci, cj = int(p['lat'] * 100), int(p['lon'] * 50)
        for i in (ci - 1, ci, ci + 1):
            for j in (cj - 1, cj, cj + 1):
                for k, la, lo in rutor.get((i, j), ()):
                    if km(p['lat'], p['lon'], la, lo) * 1000 <= r: antal[k] += 1
        return {'r': round(r / 10) * 10, 'hamtad': sv['hamtad'], 'lista': [[sv['kategorier'][k], antal[k]] for k in sorted(antal)]}
    (ut / 'platser').mkdir(parents=True, exist_ok=True)
    sok_platser, sok_id = [], []
    ordning = {m: i for i, m in enumerate(['Tunnelbana', 'Pendeltåg', 'Lokalbana', 'Spårvagn', 'Buss', 'Pendelbåt'])}
    for p in platser.lista:
        if p['id'] not in per_plats: continue
        linjer = sorted(per_plats[p['id']].values(), key=lambda x: (ordning.get(x['trafikslag'], 9), len(x['linje']), x['linje'], x['r']))
        data = {'id': p['id'], 'namn': p['name'], 'kommun': p.get('kommun'), 'lat': p['lat'], 'lon': p['lon'],
                'trafikslag': sorted({x['trafikslag'] for x in linjer}, key=lambda m: ordning.get(m, 9)),
                'alias': p.get('aliases') or [], 'site': p.get('site'), 'linjer': linjer, 'nara': nara(p),
                'lagen': sorted(lagen.get(p['id'], []), key=lambda x: (x['lage'] == '', x['lage'], x['namn']))}
        data['service'] = service(p, data['lagen'])
        (ut / 'platser' / f"{p['id']}.json").write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        bits = sum(MODE_BITS.get(m, 0) for m in p.get('modes') or [])
        # Samma radformat som typeahead-repots web/places.json, så att dess sökmotor (search.js) kan användas som den är
        sok_platser.append([p['name'], p['lat'], p['lon'], p.get('weight', 1), bits, 0, p.get('kommun') or 0,
                            [], p.get('rank_weight', p.get('weight', 1)), p.get('aliases') or 0])
        sok_id.append(p['id'])
    (ut / 'sok.json').write_text(json.dumps({'platser': sok_platser, 'id': sok_id, 'linjer': linjeindex},
                                            ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return len(sok_id)
