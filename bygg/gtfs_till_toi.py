"""Gör tidtabells-XML i samma format som SL:s TOI-export, fast från SL:s öppna GTFS-data (Trafiklab, GTFS Regional "sl").
Resultatet körs sedan med tidtabell_v8.py eller bygg_paket.py precis som riktiga TOI-filer.

    python3 gtfs_till_toi.py sl.zip --linje 74 --linje 1 --ut xml_gtfs [--hallplatser] [--fran 2026-12-13] [--till 2027-01-31]

Hämta sl.zip:  curl -o sl.zip "https://opendata.samtrafiken.se/gtfs/sl/sl.zip?key=DIN_NYCKEL"

Det som GTFS saknar och som räknas fram här:
- Dagtyper: varje tur har bara en lista med datum. En tur hör till Måndag–fredag, Lördag eller Söndag och helgdag
  om den går minst hälften av de vanliga dagarna av den typen i perioden (helgdagar och aftnar räknas inte som vanliga).
- Anmärkningar: avvikelser från mönstret blir anmärkningar ("Går inte 22 december–2 januari", "Går endast fredagar").
- Giltighet: från --fran (annars idag) till sista dagen linjen har data. Upptäcks ett tidtabellsskifte i perioden
  börjar perioden vid skiftet.
- Fritextanmärkningar från trafikplaneringen finns inte i GTFS.
"""
import csv, io, sys, zipfile, argparse, re
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
import xml.etree.ElementTree as ET

TRAFIKSLAG = {'700': 'Buss', '1000': 'Pendelbåt', '401': 'Tunnelbana', '100': 'Pendeltåg', '900': 'Spårvagn'}
LOKALBANA = {'Roslagsbanan', 'Saltsjöbanan'}
ALLMAN = 'Avvikande tider kan förekomma bland annat vid storhelger. Sök din resa i SL-appen eller på sl.se.'
MAN = ['', 'januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december']
VDAG = ['måndagar', 'tisdagar', 'onsdagar', 'torsdagar', 'fredagar', 'lördagar', 'söndagar']
KAT = {'MF': ('Måndag-fredag', [1, 2, 3, 4, 5]), 'L': ('Lördag', [6]), 'S': ('Söndag och helgdag', [7, 8])}


# ---------- svenska helgdagar och aftnar ----------
def pask(y):
    a, b, c = y % 19, y // 100, y % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25; g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    return date(y, (h + l - 7 * m + 114) // 31, (h + l - 7 * m + 114) % 31 + 1)


def helgdagar(y):
    p = pask(y)
    mids = next(date(y, 6, d) for d in range(20, 27) if date(y, 6, d).weekday() == 5)
    alla = next(date(y, 10, 31) + timedelta(d) for d in range(7) if (date(y, 10, 31) + timedelta(d)).weekday() == 5)
    helg = {date(y, 1, 1), date(y, 1, 6), p - timedelta(2), p, p + timedelta(1), date(y, 5, 1), p + timedelta(39),
            p + timedelta(49), date(y, 6, 6), mids, alla, date(y, 12, 25), date(y, 12, 26)}
    afton = {date(y, 12, 24), date(y, 12, 31), p - timedelta(1), mids - timedelta(1), p + timedelta(48)}
    return helg, afton


def kategori(d, helg):
    if d in helg or d.weekday() == 6: return 'S'
    return 'L' if d.weekday() == 5 else 'MF'


def ds(d): return f'{d.day} {MAN[d.month]}'


# ---------- inläsning ----------
class Feed:
    def __init__(self, kalla):
        self.kalla = Path(kalla)
        self.zip = zipfile.ZipFile(self.kalla) if self.kalla.suffix == '.zip' else None

    def rader(self, namn):
        if self.zip:
            with self.zip.open(namn) as fh:
                yield from csv.DictReader(io.TextIOWrapper(fh, encoding='utf-8-sig'))
        else:
            with open(self.kalla / namn, encoding='utf-8-sig') as fh:
                yield from csv.DictReader(fh)


def tid(t):
    h, m, s = map(int, t.split(':')); return h * 3600 + m * 60 + s


def tidstr(sek):
    off, r = divmod(sek, 86400); return off, f'{r // 3600:02d}:{r % 3600 // 60:02d}:{r % 60:02d}'


SL_AGENCY = '14010000000001001'


def las(feed, linjer=None):
    """Läser det som behövs för de valda linjerna (None = alla SL:s linjer). Anropen sparas kompakt för att rymmas i minnet."""
    routes = {r['route_id']: r for r in feed.rader('routes.txt')
              if r['agency_id'] == SL_AGENCY and (linjer is None or r['route_short_name'] in linjer)}
    trips = {t['trip_id']: t for t in feed.rader('trips.txt') if t['route_id'] in routes}
    tjanster = {t['service_id'] for t in trips.values()}
    datum = defaultdict(set)
    for c in feed.rader('calendar.txt'):
        if c['service_id'] not in tjanster: continue
        d = datetime.strptime(c['start_date'], '%Y%m%d').date(); slut = datetime.strptime(c['end_date'], '%Y%m%d').date()
        dagar = [c[x] == '1' for x in ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')]
        while d <= slut:
            if dagar[d.weekday()]: datum[c['service_id']].add(d)
            d += timedelta(1)
    for c in feed.rader('calendar_dates.txt'):
        if c['service_id'] in tjanster:
            d = datetime.strptime(c['date'], '%Y%m%d').date()
            (datum[c['service_id']].add if c['exception_type'] == '1' else datum[c['service_id']].discard)(d)
    stopp = {s['stop_id']: {'stop_name': s['stop_name'], 'parent_station': s.get('parent_station', ''),
             'lat': float(s.get('stop_lat') or 0), 'lon': float(s.get('stop_lon') or 0),
             'platform_code': s.get('platform_code', '')} for s in feed.rader('stops.txt')}
    operator = {a['trip_id']: a['organization_name'] for a in feed.rader('attributions.txt') if a['trip_id'] in trips and a.get('is_operator') == '1'}
    # Beställningstrafik: texten från booking_rules.txt kopplas till anropen som kräver beställning
    try: bokning = {b['booking_rule_id']: (b.get('message') or 'Resan måste beställas i förväg').strip() for b in feed.rader('booking_rules.txt')}
    except KeyError: bokning = {}
    st = defaultdict(list); intern = {}
    for r in feed.rader('stop_times.txt'):
        t = trips.get(r['trip_id'])
        if t is None: continue
        omr = stopp[r['stop_id']]['parent_station'] or r['stop_id']
        skylt = r['stop_headsign'] or t['trip_headsign']
        skylt = intern.setdefault(skylt, skylt)
        st[r['trip_id']].append((int(r['stop_sequence']), omr, tid(r['arrival_time']), tid(r['departure_time']),
                                 r['pickup_type'] != '1', r['drop_off_type'] != '1', skylt, r.get('timepoint') == '1',
                                 bokning.get(r.get('pickup_booking_rule_id') or r.get('drop_off_booking_rule_id') or '', '')))
    # Samma hållplats två gånger i rad (t.ex. två lägen vid Åkersberga station, 13:58 och 13:59) blir ett anrop:
    # ankomst från det första, avgång och skylt från det sista.
    for tid_, lista in st.items():
        lista.sort(); ihop = []
        for a in lista:
            if ihop and (a[1] == ihop[-1][1] or stopp[a[1]]['stop_name'] == stopp[ihop[-1][1]]['stop_name']):
                f = ihop[-1]
                ihop[-1] = (f[0], f[1], f[2], a[3], f[4] or a[4], f[5] or a[5], a[6], f[7] or a[7], f[8] or a[8])
            else: ihop.append(a)
        st[tid_] = ihop
    per_linje = defaultdict(list)
    for tid_, t in trips.items(): per_linje[(t['route_id'], t['direction_id'])].append(tid_)
    return routes, trips, datum, stopp, operator, st, per_linje


# ---------- turer ----------
def turer_for(trip_ids, trips, datum, st, operator, etikett=None):
    """Slår ihop turer med exakt samma tider (GTFS delar ofta upp en tur på flera trip_id med olika datum)."""
    sammanslagna = {}
    for tid_ in trip_ids:
        anrop = [a[1:] for a in sorted(st.get(tid_, []))]
        if not anrop: continue
        e = (etikett or {}).get(tid_, '')
        j = sammanslagna.setdefault((tuple(anrop), e), {'anrop': anrop, 'datum': set(), 'operator': Counter(), 'etikett': e})
        j['datum'] |= datum.get(trips[tid_]['service_id'], set())
        j['operator'][operator.get(tid_, '')] += 1
    return list(sammanslagna.values())


def sla_ihop_varianter(turer, fran, till):
    # Turer med samma hållplatser och samma avgångstid från start men små tidsskillnader längre fram (t.ex. lovvarianter)
    # räknas som samma tur. Tiderna tas från varianten som går flest dagar.
    helg = set().union(*(helgdagar(y)[0] for y in range(fran.year, till.year + 1)))
    grupper = defaultdict(list)
    for j in turer:
        j = {**j, 'datum': {d for d in j['datum'] if fran <= d <= till}}
        if not j['datum']: continue
        typer = frozenset(kategori(d, helg) for d in j['datum'] if d not in helg)   # slå bara ihop varianter för samma sorts dagar
        grupper[(tuple(a[0] for a in j['anrop']), j['anrop'][0][2], typer, j.get('etikett', ''))].append(j)
    ut = []
    for g in grupper.values():
        g.sort(key=lambda j: -len(j['datum'])); bas = dict(g[0]); bas['datum'] = set().union(*(j['datum'] for j in g))
        bas['operator'] = sum((j['operator'] for j in g), Counter()); ut.append(bas)
    return ut


def hitta_skifte(turer, fran, till):
    """Ett tidtabellsskifte = ett datum där många turer slutar före och många börjar på/efter."""
    spann = [(min(d), max(d)) for j in turer if (d := [x for x in j['datum'] if fran <= x <= till])]
    if not spann: return None
    bast, poang = None, 0
    for kand in sorted({a for a, _ in spann if a > fran}):
        fore = sum(1 for _, b in spann if b < kand); efter = sum(1 for a, _ in spann if a >= kand)
        if fore >= 0.2 * len(spann) and efter >= 0.2 * len(spann) and fore + efter >= poang: bast, poang = kand, fore + efter   # vid lika: det senare datumet
    return bast


def inre_skiften(turer, fran, till, minsta=21, max_perioder=3, tvingade=()):
    """Datum inne i perioden där en tydlig del av turerna byts ut (t.ex. nya tider från 25 mars).
    Turer som slutar inom två veckor före och turer som börjar inom två veckor efter räknas ihop, så att
    vardags- och helgturer som byts några dagar isär (påsk) ger ett gemensamt skifte. Ger en lista med (från, till)."""
    for t in sorted(tvingade):
        # Skifte strax efter SL:s skiftesdag (t.ex. ny tidtabell 19 december): den korta perioden före blir en egen period
        if fran < t <= till:
            return [(fran, t - timedelta(1))] + inre_skiften(turer, t, till, minsta, max_perioder - 1)
    # Korta avvikelser (banarbeten) är inga tidtabellsskiften: deras dagar räknas inte här
    helg = set().union(*(helgdagar(y)[0] | helgdagar(y)[1] for y in range(fran.year, till.year + 1)))
    vanl = {fran + timedelta(i) for i in range((till - fran).days + 1)} - helg
    bort = {d for a, b in korta_avvikelser([{**j, 'datum': {x for x in j['datum'] if fran <= x <= till}} for j in turer], vanl, helg)
            for d in vanl if a <= d <= b}
    spann = [(min(d), max(d)) for j in turer if (d := [x for x in j['datum'] if fran <= x <= till and x not in bort])]
    n = len(spann)
    def dela(a, b, djup):
        if djup >= max_perioder - 1 or (b - a).days < 2 * minsta: return [(a, b)]
        bast, poang = None, 0
        for c in sorted({x for x, _ in spann if a + timedelta(minsta) <= x <= b - timedelta(minsta)}):
            borjar = sum(1 for x, _ in spann if c <= x < c + timedelta(14))
            slutar = sum(1 for x, y in spann if c - timedelta(14) <= y < c and x >= a and y < b - timedelta(6))
            # Skifte: turer byts ut (några slutar, några börjar), eller en stor del tillkommer/försvinner (t.ex. skolturer från 16 januari)
            byts = borjar >= 2 and slutar >= 2 and borjar + slutar >= max(6, 0.08 * n)
            if (byts or borjar >= 0.15 * n or slutar >= 0.15 * n) and borjar + slutar > poang:
                bast, poang = c, borjar + slutar
        if not bast: return [(a, b)]
        return dela(a, bast - timedelta(1), djup + 1)[:1] + dela(bast, b, djup + 1)
    return dela(fran, till, 0)


def intervall(dagar, alla_vanliga):
    """Slår ihop datum till sammanhängande intervall, räknat över de vanliga dagarna av samma typ."""
    ordn = sorted(alla_vanliga); pos = {d: i for i, d in enumerate(ordn)}; ut = []
    for d in sorted(dagar):
        if ut and pos[d] == pos[ut[-1][1]] + 1: ut[-1][1] = d
        else: ut.append([d, d])
    return ut


def fmt_spann(a, b):
    if a == b: return ds(a)
    return f'{a.day}–{ds(b)}' if (a.year, a.month) == (b.year, b.month) else f'{ds(a)}–{ds(b)}'


def fmt_int(iv):
    delar = [fmt_spann(a, b) for a, b in iv]
    return ', '.join(delar[:-1]) + ' och ' + delar[-1] if len(delar) > 1 else delar[0]


VDAG_SING = ['måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag', 'söndag']
FORE_HELG = 'F'   # klass för vardagar före helgdag eller afton (räknas som SL:s "dag före helgdag")


def veckodagstext(wd):
    """[0,1,2,3] -> 'måndag–torsdag', [4] -> 'fredagar', [0,2] -> 'måndagar och onsdagar'."""
    wd = sorted(wd)
    if len(wd) > 2 and wd == list(range(wd[0], wd[-1] + 1)): return f'{VDAG_SING[wd[0]]}–{VDAG_SING[wd[-1]]}'
    namn = [VDAG[w] for w in wd]
    return ', '.join(namn[:-1]) + ' och ' + namn[-1] if len(namn) > 1 else namn[0]


def monster_mf(D, vanl, fore):
    """Beskriver en vardagstur som veckodagar (+ dag före helgdag), en period och undantag.
    Ger en lista med meningar, tom om turen går alla vanliga vardagar i perioden."""
    klass = lambda d: FORE_HELG if d in fore else d.weekday()
    gar = sorted(D & vanl)
    if not gar: return []
    forsta, sista = gar[0], gar[-1]
    period = {d for d in vanl if forsta <= d <= sista}
    klasser = Counter(klass(d) for d in period); traffar = Counter(klass(d) for d in D & period)
    monster = {c for c in klasser if traffar[c] >= 0.5 * klasser[c]}
    if not monster: monster = {c for c in traffar}
    vantat = {d for d in period if klass(d) in monster}
    texter = []
    # Veckodagar
    wd = sorted(c for c in monster if c != FORE_HELG)
    alla_klasser = set(klasser)
    dagar = ''
    if monster != alla_klasser:
        if FORE_HELG in monster:
            dagar = (veckodagstext(wd) + ' och dag före helgdag') if wd else 'dag före helgdag'
        elif FORE_HELG in alla_klasser and set(wd) == set(range(5)) & alla_klasser:
            dagar = 'utom dag före helgdag'
        else:
            dagar = veckodagstext(wd) + (', utom dag före helgdag' if FORE_HELG in alla_klasser and 4 not in wd else '')
    # Period
    fore_start = any(d < forsta and klass(d) in monster for d in vanl)
    efter_slut = any(d > sista and klass(d) in monster for d in vanl)
    per = fmt_spann(forsta, sista) if fore_start and efter_slut else f'från {ds(forsta)}' if fore_start else f'till och med {ds(sista)}' if efter_slut else ''
    if dagar.startswith('utom'):
        texter.append(f'Går {per}, inte dag före helgdag' if per else 'Går inte dag före helgdag')
    elif dagar:
        texter.append('Går ' + dagar + (f', {per}' if per else ''))
    elif per:
        texter.append(f'Går endast {per}' if fore_start and efter_slut else f'Går {per}')
    saknas = vantat - D
    if saknas:
        iv = intervall(saknas, vantat)
        texter.append('Går inte ' + fmt_int(iv) if len(iv) <= 4 else f'Går inte alla dagar ({len(vantat) - len(saknas)} av {len(vantat)})')
    extra = sorted((D & vanl) - vantat)
    if extra and len(extra) <= 6: texter.append('Går även ' + fmt_int([[d, d] for d in extra]))
    return texter


def korta_avvikelser(turer, vanliga_dagar, helg, max_dagar=16):
    """Korta perioder (högst ~två veckor) då trafiken tillfälligt avviker från det vanliga, t.ex. banarbeten eller
    påsklov 20–31 mars: samma veckodag före och efter perioden har samma turer, men dagarna i perioden avviker.
    Turerna klassas då utan de dagarna och perioden blir en allmän rad i stället för många anmärkningar.
    Jul/nyår räknas inte: de avvikelserna står kvar som anmärkningar. Varaktiga ändringar (nya helgtider från
    3 april) fångas inte, eftersom dagarna efter då skiljer sig från dagarna före."""
    if len(vanliga_dagar) <= 60: return []
    per_vdag = defaultdict(list)
    for d in sorted(vanliga_dagar): per_vdag[d.weekday()].append(d)
    gar = defaultdict(set)
    for i, j in enumerate(turer):
        for d in j['datum']: gar[d].add(i)
    normal = {w: {i for i in range(len(turer)) if sum(d in turer[i]['datum'] for d in ds_) >= 0.5 * len(ds_)} for w, ds_ in per_vdag.items()}
    grans = lambda w: max(2, 0.03 * len(normal[w]))
    jul = lambda d: (d.month == 12 and d.day >= 20) or (d.month == 1 and d.day <= 7)
    avv = [d for d in sorted(vanliga_dagar) if normal[d.weekday()] and not jul(d) and len(gar[d] ^ normal[d.weekday()]) >= grans(d.weekday())]
    avv_m = set(avv)
    fonster = []
    for d in avv:
        if fonster and (d - fonster[-1][-1]).days <= 3: fonster[-1].append(d)
        else: fonster.append([d])
    ut = []
    for f in fonster:
        a, b = f[0], f[-1]
        if len(f) < 2 or (b - a).days >= max_dagar: continue
        # Tillfällig: närmaste samma veckodag före och efter perioden har (nästan) samma turer
        tillfallig = 0
        for d in f:
            # Närmaste vanliga (ej avvikande) samma veckodag före och efter, inom fem veckor
            fore = next((x for x in reversed(per_vdag[d.weekday()]) if x < a and x not in avv_m), None)
            efter = next((x for x in per_vdag[d.weekday()] if x > b and x not in avv_m), None)
            if fore and efter and (a - fore).days <= 35 and (efter - b).days <= 35 and len(gar[fore] ^ gar[efter]) < grans(d.weekday()):
                tillfallig += 1
        if tillfallig >= 0.6 * len(f): ut.append((a, b))
    return ut


def klassa(turer, fran, till, storning=None):
    """Ger varje tur sina dagtyper och eventuell anmärkningstext. storning (lista) fylls med korta avvikelseperioder."""
    helg, afton = set(), set()
    for y in range(fran.year, till.year + 1):
        h, a = helgdagar(y); helg |= h; afton |= a
    dagar = [fran + timedelta(i) for i in range((till - fran).days + 1)]
    vanliga = {k: {d for d in dagar if kategori(d, helg) == k and d not in helg and d not in afton} for k in KAT}
    korta = korta_avvikelser(turer, set().union(*vanliga.values()), helg)
    bort = {d for a, b in korta for d in dagar if a <= d <= b}
    if storning is not None: storning.extend(korta)
    if bort:
        vanliga = {k: v - bort for k, v in vanliga.items()}
        turer = [{**j, 'datum': j['datum'] - bort} for j in turer]
    # Vardagar (mån–tor) före en helgdag eller nyårsafton: SL:s "dag före helgdag", trafikeras ofta som fredagar.
    # (Dagen före julafton räknas inte, julafton har egen trafik.)
    fore = {d for d in vanliga['MF'] if d.weekday() < 4 and (d + timedelta(1) in helg or (d.month, d.day) == (12, 30))}
    def helg_text(k, D):
        """Lördag/söndag: period (från/till och med) och avbrott, räknat på dagtypens vanliga dagar."""
        texter, alla_k = [], vanliga[k]
        gar = sorted(D & alla_k); saknas = alla_k - D
        if saknas and gar:
            fore_s = any(d < gar[0] for d in saknas); efter_s = any(d > gar[-1] for d in saknas)
            mitt = {d for d in saknas if gar[0] <= d <= gar[-1]}
            if fore_s and efter_s: texter.append(f'Går endast {fmt_spann(gar[0], gar[-1])}')
            elif fore_s: texter.append(f'Går från {ds(gar[0])}')
            elif efter_s: texter.append(f'Går till och med {ds(gar[-1])}')
            if mitt:
                iv = intervall(mitt, alla_k)
                texter.append('Går inte ' + fmt_int(iv) if len(iv) <= 4 else f'Går inte alla dagar ({len(gar)} av {len(alla_k)})')
        return texter

    ut = []
    for j in turer:
        D = {d for d in j['datum'] if fran <= d <= till}
        if not D: continue
        # Turen delas upp per dagtyp. Varje dagtyp där turen går regelbundet blir en egen post med egen anmärkning,
        # t.ex. en nattur som går natt mot lördag och natt mot söndag: under måndag–fredag "Går fredagar och dag
        # före helgdag", under lördag utan anmärkning. Poster med samma anmärkning slås ihop igen.
        delar = {}
        for k in KAT:
            Dk = D & vanliga[k]
            if not Dk: continue
            if len(Dk) >= 0.5 * len(vanliga[k]): delar[k] = Dk
            elif k == 'MF' and len(Dk) >= 4: delar[k] = Dk          # vissa vardagar, t.ex. fredagar
            elif k != 'MF' and len(Dk) >= max(2, 0.25 * len(vanliga[k])): delar[k] = Dk
        if not delar:
            # Går sällan: en kortare period eller enstaka datum. Turer som bara går helgdagar/aftnar hoppas över.
            kc = Counter(kategori(d, helg) for d in D if any(d in v for v in vanliga.values()))
            if not kc: continue
            k = max(KAT, key=lambda x: (kc[x], -list(KAT).index(x)))   # vid lika: MF före L före S
            delar[k] = D & vanliga[k]
        texter_per = {k: (monster_mf(Dk, vanliga['MF'], fore) if k == 'MF' else helg_text(k, Dk)) for k, Dk in delar.items()}
        extra = D - set().union(*(vanliga[k] for k in delar)) - helg - afton
        if extra and len(extra) <= 6:
            for k in texter_per: texter_per[k] = texter_per[k] + ['Går även ' + fmt_int([[d, d] for d in sorted(extra)])]
        bok = next((a[7] for a in j['anrop'] if len(a) > 7 and a[7]), '')
        grupper = {}
        for k in KAT:
            if k in texter_per: grupper.setdefault(tuple(texter_per[k]), []).append(k)
        for texter, kat in grupper.items():
            anm = ['. '.join(texter) + '.'] if texter else []
            if bok: anm.append(bok.rstrip('.') + '.')
            if j.get('etikett'): anm.append(j['etikett'])
            ut.append({**j, 'kat': kat, 'anm': anm})
    return ut


# ---------- ordning på hållplatser ----------
def ordna(sekvenser):
    """Slår ihop turernas hållplatsföljder till en ordning (topologisk sortering, varianter infogas där de hör hemma)."""
    noder, kanter, ingrad, pos = [], defaultdict(dict), Counter(), defaultdict(list)   # dict: stabil ordning oberoende av hashfrö
    for s in sekvenser:
        for i, n in enumerate(s):
            if n not in pos: noder.append(n)
            pos[n].append(i / max(1, len(s) - 1))
        for a, b in zip(s, s[1:]):
            if b not in kanter[a]: kanter[a][b] = True; ingrad[b] += 1
    medel = {n: sum(p) / len(p) for n, p in pos.items()}
    vikt = {n: len(p) for n, p in pos.items()}
    klara, ut = [n for n in noder if ingrad[n] == 0], []
    while klara:
        # Fortsätt helst på samma gren (efterföljare till förra hållplatsen), annars den mest trafikerade grenen.
        forra = set(kanter[ut[-1]]) if ut else set()
        klara.sort(key=lambda n: (n not in forra, -vikt[n], medel[n])); n = klara.pop(0); ut.append(n)
        for b in kanter[n]:
            ingrad[b] -= 1
            if ingrad[b] == 0: klara.append(b)
    ut += sorted((n for n in noder if n not in ut), key=lambda n: medel[n])   # cykler: lägg resten efter medelposition
    return ut


def med_forekomst(anrop):
    sett = Counter(); ut = []
    for a in anrop:
        sett[a[0]] += 1; ut.append(((a[0], sett[a[0]]), a))
    return ut


# ---------- XML ----------
def skylt_delar(s):
    prim, _, via = s.partition(' via '); return prim.strip(), via.strip()


def skriv_xml(fil, namn, linje, route, fran, till, mode, operator, turer, ordning, stopp, startindex=0, hallplats=False, beskrivning=''):
    """Skriver en TOI-liknande XML. ordning = lista av (område, förekomst); startindex>0 ger en hållplatstabell."""
    doc = ET.Element('Document', ID=fil.stem, Name=namn, CreatedDateTime=datetime.now().isoformat(timespec='seconds'), Source='GTFS')
    ET.SubElement(doc, 'DocumentValidity', ValidFromDate=fran.isoformat(), ValidUptoDate=till.isoformat())
    tt = ET.SubElement(doc, 'Timetable', TransportMode=mode, Description=beskrivning)
    ET.SubElement(tt, 'Contractor', Name=operator)
    ET.SubElement(tt, 'Note', NoteExplanationID='NIDG001')
    dol = ET.SubElement(tt, 'DirectionOfLine'); ET.SubElement(dol, 'IsOnLine', Designation=linje, Gid=route)
    ordning = ordning[startindex:]
    idx = {n: str(i + 1) for i, n in enumerate(ordning)}
    # destinationer per anrop
    dd = Counter()
    for j in turer:
        for k, a in med_forekomst(j['anrop']):
            if k in idx and a[3 if k == ordning[0] else 4]: dd[a[5]] += 1
    dd_id = {s: f'DD{i + 1}' for i, (s, _) in enumerate(dd.most_common())}
    tot = sum(dd.values()) or 1
    for s, n in dd.most_common():
        p, v = skylt_delar(s)
        ET.SubElement(tt, 'DestinationDisplay', ID=dd_id[s], ForJourneyPercentage=f'{100 * n / tot:.1f}', Designation=linje, PrimaryName=p, SecondaryName=v)
    lp = ET.SubElement(tt, 'LinePattern')
    andelar = radandelar(turer, ordning, hallplats)
    for i, n in enumerate(ordning):
        pct = andelar[n]
        it = ET.SubElement(lp, 'LinePatternItem', ID=idx[n], SequenceCount=str(i + 1),
                           IsUsedAsTimingPointPercentage=f'{pct:.0f}', IsExcludedFromPresentationYesNo='NO')
        ET.SubElement(it, 'StopPoint', Name=stopp[n[0]]['stop_name'], Gid=n[0])
    # anmärkningar
    nyckel = {}
    for t, _ in Counter(t for j in turer for t in j['anm']).most_common():
        nyckel[t] = chr(ord('A') + len(nyckel)) if len(nyckel) < 26 else 'Z' + str(len(nyckel))
    for kat, (gnamn, koder) in KAT.items():
        if not any(kat in j['kat'] for j in turer): continue   # ingen trafik den här dagtypen
        g = ET.SubElement(tt, 'DayTypeGroup', Name=gnamn)
        for c in koder: ET.SubElement(g, 'DayType', Code=str(c))
        et = ET.SubElement(ET.SubElement(g, 'TimeBand'), 'ExplicitTimes')
        for j in sorted((j for j in turer if kat in j['kat']), key=lambda j: j['anrop'][0][2]):
            anrop = [(k, a) for k, a in med_forekomst(j['anrop']) if k in idx]
            if hallplats:   # hållplatstabell: turen måste ta upp passagerare vid hållplatsen
                if not anrop or anrop[0][0] != ordning[0] or not anrop[0][1][3]: continue
            off, st = tidstr(anrop[0][1][2])
            sj = ET.SubElement(et, 'ServiceJourney', PlannedStartDayOffset=str(off), PlannedStartTime=st)
            for n, (k, a) in enumerate(anrop):
                ank, avg = n > 0 and a[4], n < len(anrop) - 1 and a[3]
                if not ank and not avg: continue   # varken på- eller avstigning: turen stannar inte här
                c = ET.SubElement(sj, 'Call', LinePatternItemID=idx[k])
                if ank:
                    o, s = tidstr(a[1]); ET.SubElement(c, 'Arrival', DayOffset=str(o), LatestTime=s)
                if avg:
                    o, s = tidstr(a[2]); ET.SubElement(c, 'Departure', DayOffset=str(o), EarliestTime=s, DestinationDisplayID=dd_id.get(a[5], 'DD1'))
            for t in j['anm']: ET.SubElement(sj, 'Note', NoteExplanationID=f'NID{nyckel[t]}')
    ne = ET.SubElement(tt, 'NoteExplanation', ID='NIDG001'); ET.SubElement(ne, 'TextNote', Text=ALLMAN)
    for t, k in nyckel.items():
        ne = ET.SubElement(tt, 'NoteExplanation', ID=f'NID{k}', NoteKey=k); ET.SubElement(ne, 'TextNote', Text=t)
    ET.indent(doc)
    ET.ElementTree(doc).write(fil, encoding='utf-8', xml_declaration=True)


def slug(s): return re.sub(r'[^A-Za-z0-9ÅÄÖåäö]+', '_', s).strip('_')


class IngenTrafik(Exception):
    pass


def nattlinje(turer):
    """Nattlinje: minst 80 % av turerna startar 22–05."""
    forsta = [t for j in turer if (t := j['anrop'][0][2] if j['anrop'][0][2] is not None else j['anrop'][0][1]) is not None]
    return len(forsta) >= 4 and sum(1 for t in forsta if t % 86400 >= 22 * 3600 or t % 86400 < 5 * 3600) >= 0.8 * len(forsta)


def till_natter(turer):
    """Nattlinjer redovisas per natt, som i SL:s tidtabeller ("Natt mot lördag, söndag och helgdag"): en tur hör till
    natten mot dagen efter trafikdygnets datum om den startar på kvällen, annars natten mot samma datum. Tiderna räknas
    från kvällen före, så att 23:30 kommer före 00:30."""
    ut = []
    for j in turer:
        a0 = j['anrop'][0]; t = a0[2] if a0[2] is not None else a0[1]
        if t >= 12 * 3600:
            ut.append({**j, 'datum': {d + timedelta(1) for d in j['datum']}})
        else:
            flytta = lambda x: None if x is None else x + 86400
            ut.append({**j, 'anrop': [(a[0], flytta(a[1]), flytta(a[2]), *a[3:]) for a in j['anrop']]})
    return ut


def forbered_linje(r, riktning, trip_ids, trips, datum, st, operator, idag, fran=None, till=None, behall_slut=False, etikett=None):
    """Turer, hållplatsordning och giltighet för en linje och riktning. fran/till (date) styr perioden, annars räknas den ut."""
    linje = r['route_short_name']
    mode = 'Lokalbana' if r.get('route_desc') in LOKALBANA else TRAFIKSLAG.get(r['route_type'], 'Buss')
    turer = turer_for(trip_ids, trips, datum, st, operator, etikett)
    natt = nattlinje(turer)
    if natt: turer = till_natter(turer)
    alla = {d for j in turer for d in j['datum'] if d >= idag}
    if not alla: raise IngenTrafik('ingen trafik från idag')
    fast = fran is not None or till is not None
    fran = fran or min(alla)
    till = min(till, max(alla)) if till else max(alla)
    meddelanden, tidiga, fran_sl = [], [], False
    # SL:s tidtabellsskifte i december (andra söndagen). Ligger det inom fyra veckor börjar perioden där, även för
    # linjer vars trafik inte ändras, så att giltigheten blir densamma som i SL:s tryckta tidtabeller.
    if not fast:
        sk = next(date(fran.year, 12, d) for d in range(8, 15) if date(fran.year, 12, d).weekday() == 6)
        if natt: sk += timedelta(1)   # första natten med ny tidtabell är natten mot måndag
        if fran < sk <= till and (sk - fran).days < 28:
            fran = sk; fran_sl = True; meddelanden.append(f'tidtabellsskifte {sk} (SL:s skiftesdag), perioden börjar där')
    # Tidtabellsskifte: gäller nuvarande tidtabell mindre än fyra veckor till visas den kommande, annars slutar perioden vid skiftet.
    for _ in range(3):
        if fast or not (sk := hitta_skifte(turer, fran, till)): break
        if (sk - fran).days < 28 and fran_sl and behall_slut:
            meddelanden.append(f'tidtabellsskifte {sk} strax efter skiftesdagen: egen kort period före'); tidiga.append(sk); break
        if (sk - fran).days < 28:
            meddelanden.append(f'tidtabellsskifte {sk}, perioden börjar där'); fran = sk
        elif behall_slut:
            break   # senare skiften blir egna perioder (inre_skiften)
        else:
            meddelanden.append(f'ny tidtabell från {sk}, perioden slutar dagen före'); till = sk - timedelta(1)
    raa = turer
    storning = []
    turer = klassa(sla_ihop_varianter(turer, fran, till), fran, till, storning)
    if not turer: raise IngenTrafik(f'inga vanliga turer {fran}–{till}')
    ordning = ordna([[k for k, _ in med_forekomst(j['anrop'])] for j in turer])
    op = Counter(); [op.update(j['operator']) for j in turer]; op = op.most_common(1)[0][0]
    dest = skylt_delar(Counter(j['anrop'][0][5] for j in turer).most_common(1)[0][0])[0]
    return dict(linje=linje, mode=mode, turer=turer, ordning=ordning, fran=fran, till=till, operator=op, dest=dest, raa=raa,
                beskrivning=r.get('route_desc', ''), meddelanden=meddelanden, tidiga=tidiga, storning=storning, natt=natt)


def radandelar(turer, ordning, hallplats=False):
    """Andel (procent) av turerna som har hållplatsen som tidpunkt. Sällan trafikerade grenar (<10 %) får 0."""
    tp = Counter(); passerar = Counter()
    for j in turer:
        for k, a in med_forekomst(j['anrop']):
            passerar[k] += 1; tp[k] += a[6]
    ut = {}
    for n in ordning:
        andel = passerar[n] / max(1, len(turer))
        ut[n] = 100 * tp[n] / passerar[n] if passerar[n] and (andel >= 0.1 or hallplats) else 0
    return ut


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('gtfs', help='sl.zip eller uppackad mapp')
    ap.add_argument('--linje', action='append', help='linjenummer, kan anges flera gånger')
    ap.add_argument('--alla', action='store_true', help='alla SL:s linjer')
    ap.add_argument('--ut', default='xml_gtfs')
    ap.add_argument('--hallplatser', action='store_true', help='gör även en hållplatstabell per hållplats och riktning')
    ap.add_argument('--fran'); ap.add_argument('--till')
    a = ap.parse_args()
    if not a.alla and not a.linje: ap.error('ange --linje eller --alla')
    ut = Path(a.ut); ut.mkdir(parents=True, exist_ok=True)
    routes, trips, datum, stopp, operator, st, per_linje = las(Feed(a.gtfs), None if a.alla else set(a.linje))
    idag = date.today(); antal = Counter()
    for (route_id, riktning), trip_ids in sorted(per_linje.items(), key=lambda kv: (len(routes[kv[0][0]]['route_short_name']), routes[kv[0][0]]['route_short_name'], kv[0][1])):
        r = routes[route_id]
        try:
            L = forbered_linje(r, riktning, trip_ids, trips, datum, st, operator, idag,
                               date.fromisoformat(a.fran) if a.fran else None, date.fromisoformat(a.till) if a.till else None)
            linje, mode, turer, ordning, fran, till, op, dest = (L[k] for k in ('linje', 'mode', 'turer', 'ordning', 'fran', 'till', 'operator', 'dest'))
            for m in L['meddelanden']: print(f'  linje {linje} riktning {riktning}: {m}')
            f = ut / f'G{slug(linje)}_{riktning}.XML'
            skriv_xml(f, f'Line_{linje}_to_{dest}', linje, route_id, fran, till, mode, op, turer, ordning, stopp, beskrivning=L['beskrivning'])
            print(f'{f.name}: {mode.lower()} {linje} mot {dest}, {fran}–{till}, {len(turer)} turer, {len(ordning)} hållplatser'); antal['linjetabeller'] += 1
            if a.hallplatser:
                for i, n in enumerate(ordning[:-1]):
                    if not any(k == n and x[3] for j in turer for k, x in med_forekomst(j['anrop'])): continue
                    hdest = Counter(x[5] for j in turer for k, x in med_forekomst(j['anrop']) if k == n and x[3]).most_common(1)[0][0]
                    f = ut / f'G{slug(linje)}_{riktning}_{i + 1:02d}_{slug(stopp[n[0]]["stop_name"])}.XML'
                    skriv_xml(f, f'StopPoint_{stopp[n[0]]["stop_name"]}_L{linje}_to_{skylt_delar(hdest)[0]}', linje, route_id,
                              fran, till, mode, op, turer, ordning, stopp, startindex=i, hallplats=True)
                    antal['hållplatstabeller'] += 1
        except IngenTrafik as e:
            print(f'  linje {r["route_short_name"]} riktning {riktning}: {e}'); antal['ingen trafik'] += 1
        except Exception as e:
            print(f'  FEL linje {r["route_short_name"]} riktning {riktning}: {type(e).__name__}: {e}'); antal['fel'] += 1
    print('Klart:', dict(antal))


if __name__ == '__main__':
    main()
