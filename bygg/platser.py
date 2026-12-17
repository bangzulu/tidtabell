"""Platser med linjer, hållplatslägen, nästa avgångar och service.

En plats är en SL-site (SL Transport-API /v1/sites?expand=true). Sitarna överlappar: Odenplan och
Stockholm Odenplan har samma stopområden, T-Centralen och Stockholm City nästan samma. Varje stopområde
får därför EN ägare:
  1. stationssiten (id 9000–9999) med flest stopområden som innehåller det, annars
  2. den site med minst stopområden som innehåller det (vanliga busshållplatser).
Övriga siters namn blir sökalias ("Södra station" hittar Stockholms södra).

Stopområdets nummer står i GTFS-id:t: 9021001010151000 -> 10151. Stopområden som inte finns hos någon
site grupperas som i platsuppslaget (bangzulu/typeahead, data/places.json), som också ger kommun, vikt
och trafikslag till sökindexet.
"""
import json, math, os, re, unicodedata, urllib.request
from collections import defaultdict
from datetime import date
from pathlib import Path

TYPEAHEAD = 'https://github.com/bangzulu/navet/releases/latest/download/'   # navets datarelease (platsuppslagets places.json)
MODE_BITS = {'metro': 1, 'train': 2, 'tram': 4, 'ferry': 8, 'bus': 16}
OMR_TYP = {'METROSTN': 'Tunnelbana', 'RAILWSTN': 'Pendeltåg', 'BUSTERM': 'Buss', 'SHIPBER': 'Båt', 'FERRYBER': 'Båt'}
ORDNING = ['Tunnelbana', 'Pendeltåg', 'Lokalbana', 'Spårvagn', 'Buss', 'Pendelbåt', 'Båt']


def las_json(kalla, namn):
    """Läser data/<namn> från en lokal typeahead-klon (mapp) eller från GitHub."""
    if kalla and Path(kalla, namn).exists():
        return json.loads(Path(kalla, namn).read_text(encoding='utf-8'))
    with urllib.request.urlopen(TYPEAHEAD + namn, timeout=60) as r:
        return json.loads(r.read().decode('utf-8'))


def las_fil(miljo, standard):
    f = Path(os.environ.get(miljo, standard))
    return json.loads(f.read_text(encoding='utf-8')) if f.exists() else None


def fold(s):
    s = unicodedata.normalize('NFKD', s.lower()).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()


def km(a, b, c, d):
    r = math.pi / 180
    x = math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(x))


def omr_nr(gtfs_id):
    """9021001010151000 -> 10151 (SL:s stopområdesnummer)."""
    return int(gtfs_id[7:13]) if len(gtfs_id) == 16 and gtfs_id[7:13].isdigit() else None


def ar_site(pid):
    return pid.isdigit() and len(pid) < 8


class Platser:
    def __init__(self, kalla=None):
        self.ta = [p for p in las_json(kalla, 'places.json')['places'] if p.get('type', 'stop') == 'stop']
        self.ta_av_omr = {}
        for p in self.ta:
            for i in p.get('ids') or [p['id']]: self.ta_av_omr[i] = p
        siter = las_fil('SL_SITER', 'sl_siter.json') or []
        self.typer = {}
        for sp in las_fil('SL_STOPPUNKTER', 'sl_stoppunkter.json') or []:
            if sp.get('stop_area'): self.typer[sp['stop_area']['id']] = sp['stop_area'].get('type')
        idag = date.today().isoformat()
        self.siter = {s['id']: s for s in siter if not (s.get('valid') or {}).get('upto') or s['valid']['upto'][:10] > idag}
        self.innehall = defaultdict(list)
        for s in self.siter.values():
            for a in s.get('stop_areas') or []: self.innehall[a].append(s)
        self.agare = {}
        for a, lista in self.innehall.items():
            anc = sorted((s for s in lista if 9000 <= s['id'] < 10000), key=lambda s: (-len(s['stop_areas']), s['id']))
            self.agare[a] = (anc or sorted(lista, key=lambda s: (len(s['stop_areas']), s['id'])))[0]['id']
        print(f'  SL-siter: {len(self.siter)}, stopområden med ägare: {len(self.agare)}' if siter
              else '  SL-siter saknas (sl_siter.json): grupperar som platsuppslaget')

    def pid(self, omr):
        """Plats-id för ett GTFS-stopområde: SL:s site-id, annars platsuppslagets id."""
        n = omr_nr(omr)
        if n in self.agare: return str(self.agare[n])
        p = self.ta_av_omr.get(omr)
        return p['id'] if p else None

    def omradesnamn(self, omr, pid, trafikslag):
        """Etikett för ett stopområde inom platsen: trafikslag + mest specifika andra siten (Slussen/Stadsgården -> Stadsgården)."""
        n = omr_nr(omr)
        typ = trafikslag if trafikslag in ('Lokalbana', 'Spårvagn', 'Pendelbåt') else OMR_TYP.get(self.typer.get(n)) or trafikslag
        agare = self.siter.get(int(pid)) if ar_site(pid) else None
        if not agare: return typ
        # Delsiter: "Slussen/Stadsgården", eller en site med anmärkning vars stopområden alla hör till platsen
        # ("Södra station" Rosenlundsg). Bara om stopområdet ligger i exakt en sådan.
        egna = set(agare.get('stop_areas') or [])
        delar = [s for s in self.innehall.get(n, []) if s['id'] != agare['id'] and
                 (s['name'].startswith(agare['name'] + '/') or (s.get('note') and set(s['stop_areas']) <= egna))]
        if len(delar) == 1:
            s = delar[0]
            namn = s['name'][len(agare['name']) + 1:] if s['name'].startswith(agare['name'] + '/') else s['name']
            return f"{typ} – {namn}{' (' + s['note'] + ')' if s.get('note') else ''}"
        return typ


def gruppordning(g):
    return (next((i for i, m in enumerate(ORDNING) if g.startswith(m)), 9), g)


def bygg(platser, ut, linjeposter, feed, trips, routes, stopp, linjeindex):
    """Skriver data/platser/<id>.json och data/sok.json.
    linjeposter: (route_id, riktning, fil, data) för den förvalda perioden av varje linje och riktning."""
    per_plats, omr_av_plats = defaultdict(dict), defaultdict(set)
    for route_id, r, fil, d in linjeposter:
        for i, h in enumerate(d['hpl']):
            pid = platser.pid(h['id'])
            if not pid: continue
            omr_av_plats[pid].add(h['id'])
            if not h['avg']: continue
            nyckel = (d['linje'], r)
            if nyckel in per_plats[pid]: continue
            # Planerade avgångar härifrån per dagtyp, i minuter efter trafikdygnets början (för "nästa avgång")
            tider = defaultdict(list)
            for t in d['turer']:
                for c in t['c']:
                    if c[0] == i:
                        if c[2] is not None:
                            for k in t['d']: tider[k].append(c[2] // 60)
                        break
            per_plats[pid][nyckel] = {'linje': d['linje'], 'trafikslag': d['trafikslag'], 'typ': d['typ'], 'r': r,
                                     'mot': d['mot'], 'hpl': h['id'], 'tider': {k: sorted(v) for k, v in tider.items()},
                                     **({'natt': True} if d.get('natt') else {})}
    # Hållplatslägen, linjerna som stannar vid varje läge och områdesgrupp
    linje_av_tur = {t: routes[x['route_id']]['route_short_name'] for t, x in trips.items()}
    lagelinjer = defaultdict(set)
    for rad in feed.rader('stop_times.txt'):
        l = linje_av_tur.get(rad['trip_id'])
        if l: lagelinjer[rad['stop_id']].add(l)
    slag_av_linje = {}
    for route_id, r, fil, d in linjeposter: slag_av_linje[d['linje']] = d['trafikslag']
    lagen = defaultdict(list)
    for sid, s in stopp.items():
        omr = s['parent_station']
        pid = platser.pid(omr) if omr else None
        if sid in lagelinjer and pid:
            linjer = sorted(lagelinjer[sid], key=lambda x: (len(x), x))
            slag = sorted({slag_av_linje.get(l) for l in linjer} - {None}, key=lambda m: ORDNING.index(m) if m in ORDNING else 9)
            ts = slag[0] if slag else 'Buss'
            lagen[pid].append({'id': sid, 'namn': s['stop_name'], 'lage': s.get('platform_code') or '',
                               'lat': round(s['lat'], 6), 'lon': round(s['lon'], 6), 'linjer': linjer,
                               'trafikslag': ts, 'grupp': platser.omradesnamn(omr, pid, ts)})
    # Service ur OpenStreetMap (bygg/service.py): inom 150 m från något av platsens lägen
    sv = las_fil('SERVICE', 'service.json')
    rutor = defaultdict(list)
    if sv:
        for k, la, lo in sv['punkter']: rutor[(int(la * 100), int(lo * 50))].append((k, la, lo))
    print('  service:', f"{len(sv['punkter'])} punkter från {sv['hamtad']}" if sv else 'saknas (service.json)')
    RADIE = 150

    def service(lat, lon, lagen_):
        if not sv: return None
        ref = [(l['lat'], l['lon']) for l in lagen_] or [(lat, lon)]
        rutor_ = {(int(a * 100) + di, int(b * 50) + dj) for a, b in ref for di in (-1, 0, 1) for dj in (-1, 0, 1)}
        pkt = [[k, la, lo] for ru in rutor_ for k, la, lo in rutor.get(ru, ())
               if min(km(a, b, la, lo) for a, b in ref) * 1000 <= RADIE]
        return {'r': RADIE, 'hamtad': sv['hamtad'], 'kategorier': sv['kategorier'], 'punkter': sorted(pkt)}

    def platsinfo(pid):
        omr = omr_av_plats[pid]
        ta = sorted({platser.ta_av_omr[o]['id']: platser.ta_av_omr[o] for o in omr if o in platser.ta_av_omr}.values(),
                    key=lambda p: -p.get('weight', 1))
        site = platser.siter.get(int(pid)) if ar_site(pid) else None
        alias = set()
        if site:
            egna = set(site.get('stop_areas') or [])
            # Andra siter där minst hälften av stopområdena hör hit blir sökord (Stockholm City -> T-Centralen)
            for o in omr:
                for s in platser.innehall.get(omr_nr(o), []):
                    if s['id'] != site['id'] and 2 * len(set(s['stop_areas']) & egna) >= len(s['stop_areas']): alias.add(s['name'])
            for p in ta:
                if fold(p['name']) == fold(site['name']): alias.update(p.get('aliases') or [])
            alias.discard(site['name'])
            namn, lat, lon, hint = site['name'], site.get('lat'), site.get('lon'), site.get('note') or 0
        else:
            p = ta[0]
            namn, lat, lon, hint = p['name'], p['lat'], p['lon'], 0
            alias.update(p.get('aliases') or [])
        if not lat:
            lg = lagen.get(pid) or [{'lat': ta[0]['lat'], 'lon': ta[0]['lon']}]
            lat, lon = sum(l['lat'] for l in lg) / len(lg), sum(l['lon'] for l in lg) / len(lg)
        return {'namn': namn, 'lat': round(lat, 6), 'lon': round(lon, 6), 'hint': hint, 'alias': sorted(alias, key=fold),
                'kommun': next((p.get('kommun') for p in ta if p.get('kommun')), None),
                'vikt': max([p.get('weight', 1) for p in ta] or [1]),
                'rank': max([p.get('rank_weight', p.get('weight', 1)) for p in ta] or [1]),
                'modes': sorted({m for p in ta for m in p.get('modes') or []}), 'site': site['id'] if site else None}

    (ut / 'platser').mkdir(parents=True, exist_ok=True)
    sok_platser, sok_id = [], []
    for pid in sorted(per_plats):
        info = platsinfo(pid)
        linjer = sorted(per_plats[pid].values(), key=lambda x: (ORDNING.index(x['trafikslag']) if x['trafikslag'] in ORDNING else 9,
                                                                len(x['linje']), x['linje'], x['r']))
        lg = sorted(lagen.get(pid, []), key=lambda x: (gruppordning(x['grupp']), x['lage'] == '', x['lage'], x['namn']))
        data = {'id': pid, 'namn': info['namn'], 'kommun': info['kommun'], 'lat': info['lat'], 'lon': info['lon'],
                'trafikslag': sorted({x['trafikslag'] for x in linjer}, key=lambda m: ORDNING.index(m) if m in ORDNING else 9),
                'alias': info['alias'], 'site': info['site'], 'linjer': linjer, 'lagen': lg,
                'service': service(info['lat'], info['lon'], lg)}
        (ut / 'platser' / f'{pid}.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        bits = sum(MODE_BITS.get(m, 0) for m in info['modes'])
        # Samma radformat som typeahead-repots web/places.json, så att dess sökmotor (search.js) kan användas som den är
        sok_platser.append([info['namn'], info['lat'], info['lon'], info['vikt'], bits, info['hint'], info['kommun'] or 0,
                            [], info['rank'], info['alias'] or 0])
        sok_id.append(pid)
    (ut / 'sok.json').write_text(json.dumps({'platser': sok_platser, 'id': sok_id, 'linjer': linjeindex},
                                            ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return len(sok_id)
