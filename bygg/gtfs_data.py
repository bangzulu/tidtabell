"""Gör om SL:s GTFS-data till små JSON-filer, en per linje och riktning, som webbsidan läser.

    python3 bygg/gtfs_data.py sl.zip site/data

Logiken för dagtyper, anmärkningar, giltighet och hållplatsordning finns i gtfs_till_toi.py. Här paketeras
resultatet bara om till JSON. Tider sparas som sekunder efter midnatt på trafikdygnet (kan vara över 86400).
"""
import json, math, re, sys, time
from collections import Counter
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import gtfs_till_toi as G
import platser as P

def radnyckel(s):
    m = re.match(r'(\d*)(.*)', s); return (int(m.group(1)) if m.group(1) else 10**6, m.group(2))


ORDNING = ['Tunnelbana', 'Pendeltåg', 'Lokalbana', 'Spårvagn', 'Buss', 'Pendelbåt']


BYTE = {'Tunnelbana': 'T', 'Pendeltåg': 'J', 'Spårvagn': 'L', 'Lokalbana': 'L'}


def bytespunkter(routes, trips, st, stopp):
    """Hållplatsområden där spårtrafik stannar, per bokstav (T tunnelbana, J pendeltåg, L spårväg/lokalbana)."""
    ut = []
    for t in trips.values():
        r = routes[t['route_id']]
        m = 'Lokalbana' if r.get('route_desc') in G.LOKALBANA else G.TRAFIKSLAG.get(r['route_type'], 'Buss')
        if m in BYTE: ut.append((BYTE[m], {a[1] for a in st.get(t['trip_id'], [])}))
    pkt = {}
    for b, omr in ut:
        for o in omr: pkt[(b, o)] = (stopp[o]['lat'], stopp[o]['lon'])
    return list(pkt.items())


def byten_nara(omr, stopp, punkter, egen, radie=200):
    """Spårtrafik inom gångavstånd (radie i meter, fågelvägen) från hållplatsen, utom linjens eget trafikslag."""
    lat, lon = stopp[omr]['lat'], stopp[omr]['lon']
    kx = 111320 * math.cos(math.radians(lat)); ut = set()
    for (b, o), (la, lo) in punkter:
        if b == BYTE.get(egen) or b in ut: continue
        if math.hypot((lo - lon) * kx, (la - lat) * 110540) <= radie: ut.add(b)
    return sorted(ut, key='TJL'.index)


# Linjer som inte går att visa rättvisande ur GTFS (anropsstyrda områden, färjeanslutningar …): tabellen visas med en hänvisning.
HANVISNING = json.loads((Path(__file__).parent / 'hanvisning.json').read_text(encoding='utf-8')) if (Path(__file__).parent / 'hanvisning.json').exists() else {}


def sla_ihop_s(per_linje, routes, trips, st):
    """Snabbvarianter (27S, 28S …) visas i samma tabell som grundlinjen, som i SL:s tryckta tidtabeller.
    Turerna får anmärkningen "27S: stannar inte vid alla hållplatser". Riktningen matchas på ändhållplatserna."""
    nr = {r['route_short_name']: rid for rid, r in routes.items()}
    def andar(tids):
        c = Counter()
        for t in list(tids)[:200]:
            a = sorted(st.get(t, []))
            if a: c[a[-1][1]] += 1
        return c
    ny, etiketter, alias = dict(per_linje), {}, {}
    for (rid, rikt), tids in per_linje.items():
        namn = routes[rid]['route_short_name']
        if not (namn.endswith('S') and namn[:-1] in nr): continue
        bas = nr[namn[:-1]]
        if routes[bas].get('route_desc') != routes[rid].get('route_desc'): continue
        kand = [k for k in per_linje if k[0] == bas]
        if not kand: continue
        mina = andar(tids)
        mal = max(kand, key=lambda k: sum((andar(per_linje[k]) & mina).values()))
        ny[mal] = list(ny[mal]) + list(tids); del ny[(rid, rikt)]
        etiketter.setdefault(bas, {}).update({t: f'{namn}: stannar inte vid alla hållplatser.' for t in tids})
        alias.setdefault(routes[bas]['route_short_name'], set()).add(namn)
    if alias: print('  snabbvarianter i grundlinjen:', {k: sorted(v) for k, v in alias.items()})
    return ny, etiketter, alias


def typ_av(beskrivning):
    """Linjetyp att visa. Blåbuss kommuniceras inte: alla bussar behandlas lika."""
    return '' if (beskrivning or '').strip().lower() == 'blåbuss' else beskrivning


def linjedata(L, stopp, punkter=(), plats=None):
    turer, ordning = L['turer'], L['ordning']
    andel = G.radandelar(turer, ordning)
    alla_rader = all(andel[n] > 0 for n in ordning)
    idx = {n: i for i, n in enumerate(ordning)}
    # Hållplatser: namn, om den är rad i linjetabellen, om någon tur tar upp resenärer där (då finns en hållplatstabell)
    pastig = Counter()
    for j in turer:
        anr = G.med_forekomst(j['anrop'])
        for n, (k, a) in enumerate(anr):
            if a[3] and n < len(anr) - 1: pastig[k] += 1
    # Per hållplats: hur många turer passerar (ligger mellan turens första och sista), stannar, tar upp och släpper av
    spann, stannar, mitt, pa, av = Counter(), Counter(), Counter(), Counter(), Counter()
    tur_info = []
    for j in turer:
        anr = G.med_forekomst(j['anrop'])
        pos = [idx[k] for k, a in anr if k in idx]
        if not pos: tur_info.append(None); continue
        lo, hi = min(pos), max(pos)
        for n in ordning[lo:hi + 1]: spann[n] += 1
        for m, (k, a) in enumerate(anr):
            stannar[k] += 1
            if 0 < m < len(anr) - 1:
                mitt[k] += 1; pa[k] += bool(a[3]); av[k] += bool(a[4])
        tur_info.append((lo, hi, {k for k, a in anr}))
    hpl = []
    for i, n in enumerate(ordning):
        rad = alla_rader or i in (0, len(ordning) - 1) or andel[n] > 0
        h = {'namn': stopp[n[0]]['stop_name'], 'id': n[0], 'rad': rad, 'avg': pastig[n] > 0}
        if mitt[n] and not pa[n] and av[n]: h['bara'] = 'av'       # som i SL:s tabeller: "Stannar endast för avstigning"
        elif mitt[n] and not av[n] and pa[n]: h['bara'] = 'på'
        if spann[n] >= 3 and stannar[n] <= 0.8 * spann[n]: h['vissa'] = True   # "Trafikeras endast av vissa turer"
        b = byten_nara(n[0], stopp, punkter, L['mode']) if punkter else []
        if b: h['byte'] = b
        if plats and plats.pid(n[0]): h['plats'] = plats.pid(n[0])
        hpl.append(h)
    rad_av = {n: hpl[i]['rad'] for i, n in enumerate(ordning)}
    # Turer som hoppar över hållplatser som inte är rader (de syns annars inte): "Stannar inte vid X och Y."
    extra = []
    for j, ti in zip(turer, tur_info):
        e = []
        if ti:
            lo, hi, egna = ti
            hopp = [stopp[n[0]]['stop_name'] for n in ordning[lo + 1:hi] if n not in egna and not rad_av[n] and stannar[n] >= 0.8 * spann[n]]
            if 1 <= len(hopp) <= 3:
                e.append('Stannar inte vid ' + (', '.join(hopp[:-1]) + ' och ' + hopp[-1] if len(hopp) > 1 else hopp[0]) + '.')
        extra.append(e)
    # Beställningstrafik: alla turer har samma bokningsanmärkning -> den blir en ruta för hela linjen
    bok = [t for t in set.intersection(*[set(j['anm']) for j in turer]) if re.search(r'beställ|bokas|boka ', t, re.I)] if turer else []
    bestallning = bok[0] if bok else None
    tur_anm = [[t for t in j['anm'] if t != bestallning] + e for j, e in zip(turer, extra)]
    skyltar = {}; ut_turer = []
    anm = {}
    for t, _ in Counter(t for ta in tur_anm for t in ta).most_common():
        anm[t] = chr(ord('A') + len(anm)) if len(anm) < 26 else f'Z{len(anm) - 25}'
    for j, ta in zip(turer, tur_anm):
        anr = G.med_forekomst(j['anrop']); c = []
        for n, (k, a) in enumerate(anr):
            ank = a[1] if n > 0 and a[4] else None
            avg = a[2] if n < len(anr) - 1 and a[3] else None
            if ank is None and avg is None: continue
            s = skyltar.setdefault(G.skylt_delar(a[5])[0], len(skyltar))
            c.append([idx[k], ank, avg, s])
        if len(c) < 2: continue
        t = {'d': j['kat'], 'c': c}
        if ta: t['a'] = sorted(anm[x] for x in ta)
        ut_turer.append(t)
    # Destination. Ringlinjer (turerna slutar där de börjar): "Norrtälje busstation–Harö–Norrtälje busstation",
    # riktningen anges med första tabellhållplatsen ("Harö via Nysättra vägskäl"). Är skylten samma plats som
    # starten (648Z "Rimbo" från Rimbo station) används sista hållplatsen.
    start = hpl[0]['namn']
    def samma(a, b):   # "Uppl. Väsby stn västra" ~ "Upplands Väsby station västra", "Rimbo" ~ "Rimbo station"
        x, y = (P.fold(a).split() or [''])[0], (P.fold(b).split() or [''])[0]
        return bool(x and y) and (x.startswith(y) or y.startswith(x))
    ring = sum(1 for j in turer if j['anrop'][0][0] == j['anrop'][-1][0]) >= 0.8 * len(turer) if turer else False
    mot, vand = L['dest'], None
    if ring:
        if samma(mot, start):
            s0 = stopp[ordning[0][0]]
            rader_ = [n for n in ordning if rad_av[n] and stopp[n[0]]['stop_name'] != start] or ordning[1:]
            mot = stopp[max(rader_, key=lambda n: P.km(s0['lat'], s0['lon'], stopp[n[0]]['lat'], stopp[n[0]]['lon']))[0]]['stop_name']
        vand = mot
        via = next((h['namn'] for h in hpl[1:] if h['rad'] and h['namn'] != start), None)
        if via and via != vand: mot = f'{vand} via {via}'
    elif samma(mot, start) and hpl[-1]['namn'] != start:
        mot = hpl[-1]['namn']
    return {
        'linje': L['linje'], 'trafikslag': L['mode'], 'typ': typ_av(L['beskrivning']), 'mot': mot,
        **({'ring': True, 'vand': vand} if ring else {}), **({'bestallning': bestallning} if bestallning else {}),
        'giltig': {'fran': L['fran'].isoformat(), 'till': L['till'].isoformat()},
        'allaRader': alla_rader, 'hpl': hpl, 'skyltar': list(skyltar),
        'anm': {k: t for t, k in anm.items()}, 'turer': ut_turer, 'natt': L.get('natt', False),
        'hanvisning': HANVISNING.get(L['linje']),
        'allmant': ([f'Ändrad trafik {G.fmt_int([list(x) for x in L["storning"]])}. Tiderna i tabellen gäller inte då – sök din resa i SL-appen eller på sl.se.']
                    if L.get('storning') else [])
                   + (['Tabellen visar trafiken natt för natt. Datum och veckodagar i anmärkningarna avser natten mot den dagen.'] if L.get('natt') else [])
                   + [G.ALLMAN],
    }


def main():
    kalla, ut = Path(sys.argv[1]), Path(sys.argv[2])
    typeahead = sys.argv[3] if len(sys.argv) > 3 else None   # lokal klon av bangzulu/typeahead, annars hämtas från GitHub
    (ut / 'linjer').mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    feed = G.Feed(kalla)
    version = next(feed.rader('feed_info.txt'), {}).get('feed_version', '')
    routes, trips, datum, stopp, operator, st, per_linje = G.las(feed)
    print(f'inläst på {time.time() - t0:.0f} s')
    idag = date.today(); index = {}; antal = Counter()
    punkter = bytespunkter(routes, trips, st, stopp)
    plats = P.Platser(typeahead); linjeposter = []
    per_linje, etiketter, s_alias = sla_ihop_s(per_linje, routes, trips, st)
    for (route_id, riktning), trip_ids in per_linje.items():
        r = routes[route_id]
        et = etiketter.get(route_id)
        try:
            L0 = G.forbered_linje(r, riktning, trip_ids, trips, datum, st, operator, idag, behall_slut=True, etikett=et)
        except G.IngenTrafik:
            antal['ingen trafik'] += 1; continue
        # Byts en tydlig del av turerna inne i perioden (t.ex. nya tider från 25 mars) blir det flera perioder,
        # var och en med egen tidtabell, i stället för anmärkningar som "Går till och med 24 mars".
        perioder = []
        for pf, pt in G.inre_skiften(L0['raa'], L0['fran'], L0['till'], tvingade=L0['tidiga']):
            try: perioder.append(L0 if (pf, pt) == (L0['fran'], L0['till']) else
                                 G.forbered_linje(r, riktning, trip_ids, trips, datum, st, operator, idag, fran=pf, till=pt, etikett=et))
            except G.IngenTrafik: pass
        if not perioder: antal['ingen trafik'] += 1; continue
        bas = f'{G.slug(L0["linje"])}_{riktning}'
        filer = [f'{bas}.json' if n == 0 else f'{bas}_p{n + 1}.json' for n in range(len(perioder))]
        # Förvald period: den som gäller idag, annars den första
        forval = next((n for n, L in enumerate(perioder) if L['fran'] <= idag <= L['till']), 0)
        if forval: filer[0], filer[forval] = filer[forval], filer[0]
        lista = [{'fran': L['fran'].isoformat(), 'till': L['till'].isoformat(), 'fil': f} for L, f in zip(perioder, filer)]
        for L, f in zip(perioder, filer):
            d = linjedata(L, stopp, punkter, plats); d['perioder'] = lista
            (ut / 'linjer' / f).write_text(json.dumps(d, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
            if f == f'{bas}.json': huvud = d; linjeposter.append((route_id, riktning, f, d))
        L = perioder[forval]
        post = index.setdefault(route_id, {'linje': L['linje'], 'trafikslag': L['mode'], 'typ': typ_av(L['beskrivning']), 'riktningar': []})
        post['riktningar'].append({'r': riktning, 'mot': huvud['mot'], 'fran': huvud['hpl'][0]['namn'], 'fil': f'{bas}.json',
                                   'giltig': huvud['giltig'], 'perioder': len(lista)})
        antal['riktningar'] += 1; antal['med flera perioder'] += len(lista) > 1
    linjer = sorted(index.values(), key=lambda p: (ORDNING.index(p['trafikslag']) if p['trafikslag'] in ORDNING else 99,
                                                  radnyckel(p['linje'])))
    for p in linjer: p['riktningar'].sort(key=lambda x: x['r'])
    # Sökindex för linjer: nummer, trafikslag och alias (route_long_name/route_desc i GTFS: "Saltsjöbanan", "Röda linjen" …)
    linjeindex = []
    for route_id, p in index.items():
        r = routes[route_id]
        alias = []
        for a in (r.get('route_long_name'), r.get('route_desc')):
            a = (a or '').strip()
            m = re.match(r'tunnelbanans (\S+) linje', a, re.I)
            if m: a = f'{m.group(1).capitalize()} linjen'
            if a.lower() == 'blåbuss': continue
            if a and a.lower() != p['trafikslag'].lower() and a.lower() not in [x.lower() for x in alias]: alias.append(a)
        alias += sorted(s_alias.get(p['linje'], ()))
        linjeindex.append([p['linje'], p['trafikslag'], alias, p['riktningar'][0]['r']])
    n = P.bygg(plats, ut, linjeposter, feed, trips, routes, stopp, linjeindex)
    print(f'{n} platser med linjer')
    (ut / 'linjer.json').write_text(json.dumps({'version': version, 'skapad': time.strftime('%Y-%m-%d %H:%M'), 'linjer': linjer},
                                               ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    storlek = sum(f.stat().st_size for f in (ut / 'linjer').glob('*.json'))
    print(f'klart på {time.time() - t0:.0f} s: {len(linjer)} linjer, {dict(antal)}, {storlek / 1e6:.1f} MB JSON')


if __name__ == '__main__':
    main()
