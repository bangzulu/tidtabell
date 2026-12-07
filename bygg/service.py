"""Service (hiss, toalett, biljettautomat …) i Stockholms län ur OpenStreetMap.

  python bygg/service.py service.geojsonseq service.json
  python bygg/service.py --overpass service.json      (reserv: en liten Overpass-fråga per kategori)

Indata är ett uttag ur Geofabriks Sverige-fil (se .github/workflows/bygg.yml):
  osmium extract -b 16.9,58.6,19.8,60.4 sweden.pbf -o lan.pbf
  osmium tags-filter lan.pbf nwr/highway=elevator,steps nwr/amenity=toilets,waiting_room,bicycle_parking,parking,atm \
      nwr/vending=public_transport_tickets nwr/shop=ticket nwr/emergency=defibrillator -o svc.pbf
  osmium export svc.pbf -f geojsonseq -o service.geojsonseq
Overpass används inte: servrarna svarar ofta 429/502 på en så stor fråga.
Utdata: {"hamtad": "...", "kategorier": [...], "punkter": [[kategori, lat, lon], ...]}
"""
import json, re, sys, time, urllib.parse, urllib.request
from datetime import datetime, timezone

# Ordningen är visningsordningen på platssidan. "way" = bara linjer/ytor (rulltrappa är en trappväg).
KATEGORIER = [
    ('Hiss', 'nwr["highway"="elevator"]'),
    ('Rulltrappa', 'way["highway"="steps"]["conveying"]'),
    ('Toalett', 'nwr["amenity"="toilets"]'),
    ('Biljettautomat', 'nwr["vending"="public_transport_tickets"]'),
    ('Biljettförsäljning', 'nwr["shop"="ticket"]'),
    ('Väntsal', 'nwr["amenity"="waiting_room"]'),
    ('Hjärtstartare', 'nwr["emergency"="defibrillator"]'),
    ('Cykelparkering', 'nwr["amenity"="bicycle_parking"]'),
    ('Pendelparkering', 'nwr["amenity"="parking"]["park_ride"]["park_ride"!="no"]'),
    ('Uttagsautomat', 'nwr["amenity"="atm"]'),
]


def passar(tags, filt):
    for k, op, v in re.findall(r'\["([^"]+)"(?:(!?=)"([^"]*)")?\]', filt):
        if op == '=' and tags.get(k) != v: return False
        if op == '!=' and tags.get(k) == v: return False
        if not op and k not in tags: return False
    return True


def mittpunkt(g):
    """Medelpunkt av geometrins koordinater (räcker för att placera en hiss eller en parkering)."""
    pts = []
    def samla(c):
        if c and isinstance(c[0], (int, float)): pts.append(c)
        else:
            for x in c: samla(x)
    samla(g['coordinates'])
    if not pts: return None
    return sum(p[1] for p in pts) / len(pts), sum(p[0] for p in pts) / len(pts)


SERVRAR = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
           'https://overpass.kumi.systems/api/interpreter']


def overpass():
    """Reserv när OSM-uttaget inte går att ladda ner: en fråga per kategori, så att varje fråga är liten."""
    punkter = []
    for i, (_, filt) in enumerate(KATEGORIER):
        q = f'[out:json][timeout:90][bbox:58.6,16.9,60.4,19.8];{filt};out center;'
        for forsok in range(6):
            url = SERVRAR[forsok % len(SERVRAR)]
            try:
                req = urllib.request.Request(url, data=urllib.parse.urlencode({'data': q}).encode(),
                                             headers={'User-Agent': 'bangzulu-tidtabell/1.0 (github.com/bangzulu/tidtabell)'})
                with urllib.request.urlopen(req, timeout=120) as r:
                    d = json.loads(r.read().decode('utf-8'))
                for e in d.get('elements', []):
                    c = e if 'lat' in e else e.get('center')
                    if c: punkter.append([i, round(c['lat'], 6), round(c['lon'], 6)])
                print(f'  {KATEGORIER[i][0]}: {len(d.get("elements", []))}')
                break
            except Exception as e:
                print(f'  {KATEGORIER[i][0]} {url}: {e}', file=sys.stderr)
                time.sleep(10 * (forsok + 1))
        else:
            raise SystemExit(f'Overpass svarade inte för {KATEGORIER[i][0]}')
    return punkter


def main():
    if sys.argv[1] == '--overpass':
        ut, punkter = sys.argv[2], overpass()
    else:
        ut, punkter = sys.argv[2], las_export(sys.argv[1])
    skriv(ut, punkter)


def las_export(inn):
    punkter = []
    with open(inn, encoding='utf-8') as f:
        for rad in f:
            rad = rad.strip().lstrip('\x1e')
            if not rad: continue
            e = json.loads(rad)
            t, g = e.get('properties') or {}, e.get('geometry')
            if not g: continue
            for i, (_, filt) in enumerate(KATEGORIER):
                if filt.startswith('way') and g['type'] == 'Point': continue
                if passar(t, filt):
                    m = mittpunkt(g)
                    if m: punkter.append([i, round(m[0], 6), round(m[1], 6)])
                    break
    return punkter


def skriv(ut, punkter):
    # Sluten väg exporteras både som linje och som yta: ta bort dubbletter
    punkter = sorted({tuple(x) for x in punkter})
    with open(ut, 'w', encoding='utf-8') as f:
        json.dump({'hamtad': datetime.now(timezone.utc).strftime('%Y-%m-%d'), 'kategorier': [k for k, _ in KATEGORIER],
                   'punkter': punkter}, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(punkter)} servicepunkter -> {ut}')


if __name__ == '__main__':
    main()
