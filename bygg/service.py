"""Hämtar service (hiss, toalett, biljettautomat …) i Stockholms län ur OpenStreetMap via Overpass.

  python bygg/service.py service.json

Körs i bygget i stället för i webbläsaren: Overpass-servrarna svarar ofta 429 (fullt) på
enskilda frågor från besökare. Här görs en enda fråga för hela länet, med flera servrar och omförsök.
Utdata: {"hamtad": "...", "kategorier": [...], "punkter": [[kategori, lat, lon], ...]}
"""
import json, sys, time, urllib.parse, urllib.request
from datetime import datetime, timezone

SERVRAR = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter',
           'https://overpass.private.coffee/api/interpreter']
BBOX = '58.6,16.9,60.4,19.8'
# Ordningen är visningsordningen på platssidan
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
    import re
    for k, op, v in re.findall(r'\["([^"]+)"(?:(!?=)"([^"]*)")?\]', filt):
        if op == '=' and tags.get(k) != v: return False
        if op == '!=' and tags.get(k) == v: return False
        if not op and k not in tags: return False
    return True


def hamta():
    fraga = f'[out:json][timeout:180][bbox:{BBOX}];(' + ''.join(f'{f};' for _, f in KATEGORIER) + ');out center tags;'
    data = urllib.parse.urlencode({'data': fraga}).encode()
    fel = []
    for forsok in range(2):
        for url in SERVRAR:
            try:
                req = urllib.request.Request(url, data=data, headers={'User-Agent': 'bangzulu-tidtabell/1.0 (github.com/bangzulu/tidtabell)'})
                with urllib.request.urlopen(req, timeout=200) as r:
                    return json.loads(r.read().decode('utf-8'))
            except Exception as e:
                fel.append(f'{url}: {e}')
                print('  ', fel[-1], file=sys.stderr)
        if forsok == 0: time.sleep(20)
    raise SystemExit('Overpass svarade inte: ' + '; '.join(fel[-3:]))


def main():
    ut = sys.argv[1] if len(sys.argv) > 1 else 'service.json'
    d = hamta()
    punkter = []
    for e in d.get('elements', []):
        t = e.get('tags') or {}
        lat, lon = (e['lat'], e['lon']) if 'lat' in e else ((e.get('center') or {}).get('lat'), (e.get('center') or {}).get('lon'))
        if lat is None: continue
        for i, (_, f) in enumerate(KATEGORIER):
            if passar(t, f):
                punkter.append([i, round(lat, 6), round(lon, 6)]); break
    with open(ut, 'w', encoding='utf-8') as f:
        json.dump({'hamtad': datetime.now(timezone.utc).strftime('%Y-%m-%d'), 'kategorier': [k for k, _ in KATEGORIER],
                   'punkter': punkter}, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(punkter)} servicepunkter -> {ut}')


if __name__ == '__main__':
    main()
