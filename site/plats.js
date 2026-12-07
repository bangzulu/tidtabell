/* Sök (platser och linjer) och platssidan: linjer från platsen, realtidsavgångar, störningar, karta och service.
   Realtid och störningar hämtas direkt i webbläsaren från SL:s öppna API:er (kräver ingen nyckel). */
'use strict';

const SL_TRANSPORT = 'https://transport.integration.sl.se/v1';
const SL_STORNING = 'https://deviations.integration.sl.se/v1/messages';
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
const MODE_SV = { metro: 'Tunnelbana', train: 'Pendeltåg', tram: 'Spårväg', ferry: 'Båt', bus: 'Buss' };
const API_MODE = { METRO: 'Tunnelbana', TRAIN: 'Pendeltåg', TRAM: 'Spårvagn', BUS: 'Buss', SHIP: 'Båt', FERRY: 'Pendelbåt', TAXI: 'Taxi' };
const foldSv = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const lista = (v) => (v.length > 1 ? v.slice(0, -1).join(', ') + ' och ' + v[v.length - 1] : v[0] || '');
const klock = (iso) => new Date(iso).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
const tidpunktText = (iso) => new Date(iso).toLocaleString('sv-SE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/* ---------------- Sök ---------------- */
let sok = null;   // { index, id, linjer }
function laddaSok() {
  if (!laddaSok.p) {
    laddaSok.p = Promise.all([hamta('data/sok.json'), hamta('sok-alias.json').catch(() => ({}))]).then(([s, alias]) => {
      sok = { index: new PlaceIndex(decodeData(s.platser), alias, { types: { stop: true, poi: false, address: false } }),
        id: s.id, linjer: s.linjer.map(([linje, trafikslag, alias, r]) => ({ linje, trafikslag, alias, r,
          ord: foldSv([trafikslag, ...alias].join(' ')).split(' ') })) };
      return sok;
    });
  }
  return laddaSok.p;
}

// Linjer: siffror matchar linjenumret från början, ord matchar trafikslag eller alias ("röda", "saltsjöbanan", "blåbuss").
function sokLinjer(q) {
  const t = foldSv(q).split(' ').filter((x) => x && x !== 'linje' && x !== 'linjen');
  if (!t.length) return [];
  const num = t.filter((x) => /\d/.test(x)), ord = t.filter((x) => !/\d/.test(x));
  if (num.length > 1) return [];
  const traff = sok.linjer.filter((l) => {
    const ln = l.linje.toLowerCase();
    if (num.length && !ln.startsWith(num[0])) return false;
    if (!ord.every((w) => l.ord.some((o) => o.startsWith(w)))) return false;
    // Bara trafikslag ("buss") räcker inte – då blir det hundratals linjer
    return num.length || ord.some((w) => foldSv(l.alias.join(' ')).split(' ').some((o) => o.startsWith(w)));
  });
  return traff.sort((a, b) => (num.length ? (a.linje.toLowerCase() !== num[0]) - (b.linje.toLowerCase() !== num[0]) : 0)
    || a.linje.length - b.linje.length || a.linje.localeCompare(b.linje, 'sv'));
}

function sokForslag(q) {
  const linjer = sokLinjer(q).slice(0, 6).map((l) => ({
    typ: 'linje', href: `#linje=${encodeURIComponent(l.linje)}`, text: `${l.linje}`,
    hint: [l.trafikslag, ...l.alias.filter((a) => a.toLowerCase() !== l.trafikslag.toLowerCase())].join(' · '),
    tal: `Linje ${l.linje}, ${[l.trafikslag, ...l.alias].join(', ')}`, trafikslag: l.trafikslag, typtext: l.alias.join(' ') }));
  const platser = sok.index.search(q, 8).map((r) => {
    const id = sok.id[Number(r.id.slice(1))];
    const moder = (r.modes || []).map((m) => MODE_SV[m]).filter(Boolean);
    return { typ: 'plats', href: `#plats=${id}`, text: r.name, hint: [r.kommun, ...moder].filter(Boolean).join(' · '),
      alias: r.matchedAlias, tal: `${r.name}${r.matchedAlias ? ` (${r.matchedAlias})` : ''}, ${[r.kommun, lista(moder)].filter(Boolean).join(', ')}` };
  });
  const tidigt = /^\s*\d/.test(q) || (linjer.length && !sok.index.search(q, 1).some((r) => !r.typo));
  return tidigt ? [...linjer, ...platser] : [...platser, ...linjer];
}

function startaSok() {
  const inp = $('sok'), lb = $('sok-lista'), antal = $('sok-antal');
  let forslag = [], aktiv = -1, tid = 0;
  const stang = () => { lb.hidden = true; inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); aktiv = -1; };
  const markera = (i) => {
    aktiv = i;
    lb.querySelectorAll('[role=option]').forEach((el, k) => el.setAttribute('aria-selected', k === i ? 'true' : 'false'));
    if (i >= 0) { inp.setAttribute('aria-activedescendant', `sok-${i}`); $(`sok-${i}`).scrollIntoView({ block: 'nearest' }); }
    else inp.removeAttribute('aria-activedescendant');
  };
  const valj = (i) => {
    const f = forslag[i]; if (!f) return;
    inp.value = f.text.match(/^\d/) && f.typ === 'linje' ? `Linje ${f.text}` : f.text;
    stang();
    if (location.hash === f.href) visa(); else location.hash = f.href;
  };
  const rita = () => {
    const q = inp.value.trim();
    if (!q || !sok) { forslag = []; lb.innerHTML = ''; stang(); antal.textContent = ''; return; }
    forslag = sokForslag(q);
    lb.innerHTML = forslag.map((f, i) => `<li id="sok-${i}" role="option" aria-selected="false" class="${f.typ}" data-i="${i}">`
      + (f.typ === 'linje' ? `<span class="lbadge" style="${stil(f.text, f.trafikslag, f.typtext)}" aria-hidden="true">${esc(f.text)}</span>`
        : `<span class="pnamn" aria-hidden="true">${esc(f.text)}${f.alias ? ` <span class="alias">(${esc(f.alias)})</span>` : ''}</span>`)
      + `<span class="hint" aria-hidden="true">${esc(f.hint)}</span><span class="sr-only">${esc(f.tal)}</span></li>`).join('');
    const visas = forslag.length > 0;
    lb.hidden = !visas; inp.setAttribute('aria-expanded', String(visas)); markera(-1);
    clearTimeout(tid);
    tid = setTimeout(() => { antal.textContent = visas ? `${forslag.length} förslag. Använd pil upp och ner för att välja.` : 'Inga träffar.'; }, 600);
  };
  inp.addEventListener('focus', () => laddaSok().then(() => { if (inp.value.trim()) rita(); }), { once: false });
  inp.addEventListener('input', () => laddaSok().then(rita));
  inp.addEventListener('keydown', (e) => {
    const n = forslag.length;
    if (e.key === 'ArrowDown') { e.preventDefault(); if (lb.hidden && n) { lb.hidden = false; inp.setAttribute('aria-expanded', 'true'); } if (n) markera((aktiv + 1) % n); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (n) markera(aktiv <= 0 ? n - 1 : aktiv - 1); }
    else if (e.key === 'Enter') { if (n && !lb.hidden) { e.preventDefault(); valj(aktiv >= 0 ? aktiv : 0); } }
    else if (e.key === 'Escape') { if (!lb.hidden) { e.preventDefault(); stang(); } else inp.value = ''; }
    else if (e.key === 'Tab') stang();
  });
  lb.addEventListener('mousedown', (e) => e.preventDefault());   // behåll fokus i fältet
  lb.addEventListener('click', (e) => { const li = e.target.closest('[role=option]'); if (li) valj(Number(li.dataset.i)); });
  inp.addEventListener('blur', () => setTimeout(stang, 100));
  $('sok-form').addEventListener('submit', (e) => { e.preventDefault(); if (forslag.length) valj(aktiv >= 0 ? aktiv : 0); });
}

/* ---------------- Platssidan ---------------- */
let platsTimer = 0;

async function visaPlats(id) {
  const ut = $('resultat');
  status('Hämtar platsen …');
  let p;
  try { p = await hamta(`data/platser/${encodeURIComponent(id)}.json`); } catch (e) { status('Hittar ingen sådan plats.'); return; }
  const moder = p.trafikslag;
  const html = `<div class="sheet plats" style="${stil('', moder[0], '')}">`
    + `<header><div class="top"><span class="ikon" aria-hidden="true">${ikonFor(moder[0])}</span><h1 tabindex="-1">${SR('Plats ')}${esc(p.namn)}</h1></div>`
    + `<p class="mode">${esc([moder.join(' · '), p.kommun].filter(Boolean).join(' · '))}</p></header>`
    + '<main class="plats-main">'
    + `<section class="avgangar" aria-labelledby="avg-rubrik"><h2 id="avg-rubrik">Avgångar just nu</h2><div id="avg-innehall"><p>Hämtar avgångar …</p></div></section>`
    + `<section class="storningar" aria-labelledby="st-rubrik"><h2 id="st-rubrik">Störningar och ändringar</h2><div id="st-innehall"><p>Hämtar störningar …</p></div></section>`
    + linjerHtml(p)
    + lagenHtml(p)
    + `<section class="service" aria-labelledby="sv-rubrik"><h2 id="sv-rubrik">Service på platsen</h2><div id="sv-innehall"><p>Hämtar service …</p></div></section>`
    + '</main></div>';
  ut.innerHTML = html;
  document.title = `${p.namn} – avgångar och linjer (prototyp)`;
  status(`Visar ${p.namn}.`);
  const h1 = ut.querySelector('h1'); if (h1) h1.focus();
  hamtaAvgangar(p);
  hamtaStorningar(p);
  ritaKarta(p);
  hamtaService(p);
}

function linjerHtml(p) {
  const grupper = {};
  p.linjer.forEach((l) => { const g = (grupper[l.trafikslag] = grupper[l.trafikslag] || {}); (g[l.linje] = g[l.linje] || []).push(l); });
  const delar = Object.entries(grupper).map(([mode, linjer]) => `<div class="lgrupp"><h3>${esc(mode)}</h3><ul class="plain linjelista">`
    + Object.values(linjer).map((rikt) => {
      const l = rikt[0];
      const t = (l.typ || '').replace(/^tunnelbanans (\S+) linje$/i, (_, f) => f[0].toUpperCase() + f.slice(1) + ' linjen');
      const typ = t && t.toLowerCase() !== mode.toLowerCase() ? `<span class="typ">${esc(t[0].toUpperCase() + t.slice(1))}</span>` : '';
      return `<li style="${stil(l.linje, mode, l.typ)}"><a class="lbadge" href="${hashFor(l.linje, l.r)}">${SR(`Linjetidtabell för ${mode.toLowerCase()} linje `)}${esc(l.linje)}</a>`
        + `<div>${typ}<ul class="plain rikt">` + rikt.map((x) => `<li><a href="${hashFor(x.linje, x.r, x.hpl)}">${SR(`Avgångar med linje ${esc(x.linje)} `)}mot ${esc(x.mot)}</a></li>`).join('') + '</ul></div></li>';
    }).join('') + '</ul></div>').join('');
  const nara = (p.nara || []).map((n) => `<li><a href="#plats=${esc(n.id)}">${esc(n.namn)}</a> <span class="typ">${esc(lista(n.trafikslag))}, ${n.meter} m</span></li>`).join('');
  return `<section class="platslinjer" aria-labelledby="li-rubrik"><h2 id="li-rubrik">Linjer från ${esc(p.namn)}</h2>`
    + `<p class="hjalp">Linjenumret öppnar linjetidtabellen, riktningen öppnar avgångarna härifrån.</p><div class="lgrupper">${delar}</div>`
    + (nara ? `<h3>I närheten</h3><ul class="plain naralista">${nara}</ul>` : '') + '</section>';
}

function lagenHtml(p) {
  if (!p.lagen.length) return '';
  const visaNamn = p.lagen.some((l) => l.namn !== p.namn);
  const rader = p.lagen.map((l) => `<tr><th scope="row">${l.lage ? esc(l.lage) : SR('Inget lägesnummer') + '<span aria-hidden="true">–</span>'}</th>`
    + (visaNamn ? `<td>${esc(l.namn)}</td>` : '') + `<td>${esc(l.linjer.join(', '))}</td></tr>`).join('');
  return `<section class="lagen" aria-labelledby="la-rubrik"><h2 id="la-rubrik">Hållplatslägen</h2><div class="lagen-grid">`
    + `<div id="karta" class="karta" role="region" aria-label="Karta över hållplatslägena vid ${esc(p.namn)}. Samma uppgifter finns i tabellen."></div>`
    + `<div class="block" role="region" tabindex="0" aria-labelledby="la-cap"><table class="lagetabell"><caption id="la-cap">Lägen och linjer som stannar där</caption>`
    + `<thead><tr><th scope="col">Läge</th>${visaNamn ? '<th scope="col">Hållplats</th>' : ''}<th scope="col">Linjer</th></tr></thead><tbody>${rader}</tbody></table></div>`
    + '</div></section>';
}

async function hamtaJson(url, opt) {
  const r = await fetch(url, opt);
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

/* Realtidsavgångar (SL Transport-API). Uppdateras med knappen; inget uppdateras av sig självt. */
async function hamtaAvgangar(p) {
  const box = $('avg-innehall');
  if (!p.site) { box.innerHTML = '<p>Realtidsavgångar finns inte för den här platsen.</p>'; return; }
  let d;
  try { d = await hamtaJson(`${SL_TRANSPORT}/sites/${p.site}/departures?forecast=60`); }
  catch (e) { if (box.isConnected) box.innerHTML = '<p>Kunde inte hämta avgångarna just nu.</p>'; return; }
  if (!box.isConnected) return;
  const avg = (d.departures || []).filter((x) => x.line);
  const nu = new Date().toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
  const knapp = `<p class="uppd"><span>Uppdaterad ${nu}.</span> <button type="button" class="knapp" id="avg-uppd">Uppdatera avgångarna</button></p>`;
  if (!avg.length) { box.innerHTML = knapp + '<p>Inga avgångar den närmaste timmen.</p>'; }
  else {
    const grupper = {};
    avg.forEach((x) => { const m = API_MODE[x.line.transport_mode] || 'Övrigt'; (grupper[m] = grupper[m] || []).push(x); });
    box.innerHTML = knapp + Object.entries(grupper).map(([mode, lista2], gi) => {
      const rader = lista2.slice(0, 12).map((x) => {
        const linje = x.line.designation || String(x.line.id);
        const finns = index && linjePost(linje);
        const nr = finns ? `<a class="lbadge" href="${hashFor(linje, '')}">${SR('Linjetidtabell för linje ')}${esc(linje)}</a>` : `<span class="lbadge">${esc(linje)}</span>`;
        const installd = x.state === 'CANCELLED';
        const tid = installd ? `<s aria-hidden="true">${esc(klock(x.scheduled))}</s>${SR(`Avgång ${klock(x.scheduled)} är inställd.`)} <b>Inställd</b>` : esc(x.display || klock(x.expected || x.scheduled));
        const avv = (x.deviations || []).map((v) => v.message).filter(Boolean);
        return `<tr style="${stil(linje, mode === 'Pendelbåt' ? 'Pendelbåt' : mode, x.line.group_of_lines || '')}"><td>${nr}</td><th scope="row">${esc(x.destination || '')}${avv.length ? `<span class="avvik">${esc(avv[0])}</span>` : ''}</th>`
          + `<td>${esc((x.stop_point && x.stop_point.designation) || '')}</td><td class="tid">${tid}</td></tr>`;
      }).join('');
      return `<div class="block" role="region" tabindex="0" aria-labelledby="avg-cap-${gi}"><table class="avgtabell"><caption id="avg-cap-${gi}">${esc(mode)}</caption>`
        + '<thead><tr><th scope="col">Linje</th><th scope="col">Mot</th><th scope="col">Läge</th><th scope="col">Avgår</th></tr></thead>'
        + `<tbody>${rader}</tbody></table></div>`;
    }).join('');
  }
  $('avg-uppd').addEventListener('click', () => { box.setAttribute('aria-busy', 'true'); hamtaAvgangar(p).then(() => { box.removeAttribute('aria-busy'); status('Avgångarna är uppdaterade.'); $('avg-uppd') && $('avg-uppd').focus(); }); });
}

/* Störningar (SL Deviations-API) för platsens site */
async function hamtaStorningar(p) {
  const box = $('st-innehall');
  if (!p.site) { box.innerHTML = '<p>Störningsinformation finns inte för den här platsen.</p>'; return; }
  let d;
  try { d = await hamtaJson(`${SL_STORNING}?site=${p.site}`); }
  catch (e) { if (box.isConnected) box.innerHTML = '<p>Kunde inte hämta störningsinformationen just nu.</p>'; return; }
  if (!box.isConnected) return;
  const msg = (Array.isArray(d) ? d : []).map((m) => {
    const v = (m.message_variants || []).find((x) => x.language === 'sv') || (m.message_variants || [])[0] || {};
    return { rubrik: v.header, text: v.details, fran: m.publish && m.publish.from, till: m.publish && m.publish.upto, prio: (m.priority && m.priority.importance_level) || 0,
      linjer: ((m.scope && m.scope.lines) || []).map((l) => l.designation).filter(Boolean) };
  }).filter((m) => m.rubrik || m.text).sort((a, b) => b.prio - a.prio);
  if (!msg.length) { box.innerHTML = '<p>Inga kända störningar på platsen just nu.</p>'; return; }
  box.innerHTML = '<ul class="plain storlista">' + msg.map((m) => `<li><h3>${esc(m.rubrik || 'Meddelande')}</h3>`
    + (m.linjer.length ? `<p class="berorda">Gäller linje ${esc(lista([...new Set(m.linjer)]))}.</p>` : '')
    + (m.text ? `<p>${esc(m.text)}</p>` : '')
    + (m.fran ? `<p class="giltig">Från ${esc(tidpunktText(m.fran))}${m.till ? ` till ${esc(tidpunktText(m.till))}` : ''}.</p>` : '') + '</li>').join('') + '</ul>';
}

/* Karta (Leaflet + OpenStreetMap) – kompletterar tabellen med lägen, som har samma uppgifter */
function laddaLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (!laddaLeaflet.p) {
    laddaLeaflet.p = new Promise((ok, fel) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = LEAFLET + 'leaflet.min.css'; document.head.appendChild(css);
      const s = document.createElement('script'); s.src = LEAFLET + 'leaflet.min.js'; s.onload = () => ok(window.L); s.onerror = fel; document.head.appendChild(s);
    });
  }
  return laddaLeaflet.p;
}

async function ritaKarta(p) {
  const el = $('karta'); if (!el) return;
  let L;
  try { L = await laddaLeaflet(); } catch (e) { el.innerHTML = '<p class="hjalp">Kartan kunde inte laddas. Lägena finns i tabellen.</p>'; return; }
  if (!el.isConnected) return;
  const karta = L.map(el, { scrollWheelZoom: false, keyboardPanDelta: 60 });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(karta);
  const pkt = p.lagen.map((l) => {
    const ikon = L.divIcon({ className: 'lage-ikon', html: `<span>${esc(l.lage || '•')}</span>`, iconSize: [26, 26] });
    L.marker([l.lat, l.lon], { icon: ikon, keyboard: false, title: `Läge ${l.lage || ''}: ${l.linjer.join(', ')}` })
      .bindTooltip(`${l.lage ? `Läge ${esc(l.lage)}: ` : ''}${esc(l.linjer.join(', '))}`).addTo(karta);
    return [l.lat, l.lon];
  });
  if (pkt.length > 1) karta.fitBounds(pkt, { padding: [30, 30], maxZoom: 18 }); else karta.setView(pkt[0] || [p.lat, p.lon], 17);
  karta.attributionControl.setPrefix(false);
}

/* Service: SL publicerar inte serviceutbud som öppen data, så det hämtas ur OpenStreetMap (Overpass) runt platsen. */
const SERVICE = [
  ['Hiss', 'nwr[highway=elevator]'],
  ['Rulltrappa', 'way[highway=steps][conveying]'],
  ['Toalett', 'nwr[amenity=toilets]'],
  ['Biljettautomat', 'nwr[vending=public_transport_tickets]'],
  ['Biljettförsäljning', 'nwr[shop=ticket]'],
  ['Väntsal', 'nwr[amenity=waiting_room]'],
  ['Hjärtstartare', 'nwr[emergency=defibrillator]'],
  ['Cykelparkering', 'nwr[amenity=bicycle_parking]'],
  ['Pendelparkering', 'nwr[amenity=parking][park_ride][park_ride!=no]'],
  ['Uttagsautomat', 'nwr[amenity=atm]'],
];
async function hamtaService(p) {
  const box = $('sv-innehall');
  const r = Math.min(400, Math.max(120, ...p.lagen.map((l) => 1000 * haversineKm(p.lat, p.lon, l.lat, l.lon) + 80)));
  const fraga = `[out:json][timeout:20];(${SERVICE.map(([, f], i) => `${f.replace(/^(nwr|way)/, `$1(around:${Math.round(r)},${p.lat},${p.lon})`)};`).join('')});out tags;`;
  let d;
  try { d = await hamtaJson(OVERPASS, { method: 'POST', body: 'data=' + encodeURIComponent(fraga), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }); }
  catch (e) { if (box.isConnected) box.innerHTML = '<p>Kunde inte hämta uppgifter om service just nu.</p>'; return; }
  if (!box.isConnected) return;
  const passar = (t, f) => [...f.matchAll(/\[([^\]=!]+)(!?=)?([^\]]*)\]/g)].every(([, k, op, v]) => (op === '=' ? t[k] === v : op === '!=' ? t[k] !== v : k in t));
  const antal = SERVICE.map(([namn, f]) => [namn, (d.elements || []).filter((e) => passar(e.tags || {}, f)).length]).filter(([, n]) => n);
  box.innerHTML = (antal.length ? `<ul class="plain servicelista">${antal.map(([n, k]) => `<li>${esc(n)}${k > 1 ? ` <span class="antal">(${k})</span>` : ''}</li>`).join('')}</ul>`
    : '<p>Ingen service registrerad i närheten.</p>')
    + `<p class="hjalp">Inom cirka ${Math.round(r / 10) * 10} meter. Uppgifterna kommer från OpenStreetMap och kan vara ofullständiga – SL publicerar inte serviceutbudet som öppen data.</p>`;
}
