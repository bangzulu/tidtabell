/* Sök (platser och linjer) och platssidan: linjer från platsen, realtidsavgångar, störningar, karta och service.
   Realtid och störningar hämtas direkt i webbläsaren från SL:s öppna API:er (kräver ingen nyckel). */
'use strict';

const SL_TRANSPORT = 'https://transport.integration.sl.se/v1';
const SL_STORNING = 'https://deviations.integration.sl.se/v1/messages';
const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
const KLUSTER = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/';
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
        id: s.id, linjer: s.linjer.map(([linje, trafikslag, a, r]) => {
          const alias = a.filter((x) => typAv(x));
          return { linje, trafikslag, alias, r, ord: foldSv([trafikslag, ...alias].join(' ')).split(' ') };
        }) };
      return sok;
    });
  }
  return laddaSok.p;
}

// Linjer: siffror matchar linjenumret från början, ord matchar trafikslag eller alias ("röda", "saltsjöbanan", "tvärbanan").
function sokLinjer(q) {
  const t = foldSv(q).split(' ').filter((x) => x && x !== 'linje' && x !== 'linjen');
  if (!t.length) return [];
  const num = t.filter((x) => /\d/.test(x)), ord = t.filter((x) => !/\d/.test(x));
  if (num.length > 1) return [];
  const traff = sok.linjer.filter((l) => {
    const ln = l.linje.toLowerCase();
    if (num.length && !ln.startsWith(num[0]) && !l.alias.some((a) => a.toLowerCase().startsWith(num[0]))) return false;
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
    return { typ: 'plats', href: `#plats=${id}`, text: r.name, hint: [r.hint, r.kommun, ...moder].filter(Boolean).join(' · '),
      alias: r.matchedAlias, tal: `${r.name}${r.matchedAlias ? ` (${r.matchedAlias})` : ''}, ${[r.hint, r.kommun, lista(moder)].filter(Boolean).join(', ')}` };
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
let aktuell = null;   // { p, karta, markorer, servicelager, avbrott }

const SEKTIONER = [['avg-rubrik', 'Avgångar'], ['st-rubrik', 'Störningar'], ['li-rubrik', 'Linjer'], ['la-rubrik', 'Lägen'], ['sv-rubrik', 'Service']];
const REALTID_IKON = '<svg class="rt" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M2 6.5a8.5 8.5 0 0 1 12 0M4.3 8.8a5.2 5.2 0 0 1 7.4 0M6.6 11.1a2 2 0 0 1 2.8 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

function felRuta(text) { status(text); $('resultat').innerHTML = `<p class="fel" role="alert">${esc(text)}</p>`; }

async function visaPlats(id) {
  const ut = $('resultat');
  status('Hämtar platsen …');
  let p;
  try { p = await hamta(`data/platser/${encodeURIComponent(id)}.json`); } catch (e) { felRuta('Hittar ingen sådan plats.'); return; }
  aktuell = { p, avbrott: { storning: [], stopp: [] } };
  const moder = p.trafikslag;
  const nav = `<nav class="platsnav" aria-label="På sidan"><ul class="plain">${SEKTIONER.filter(([id2]) => id2 !== 'la-rubrik' || p.lagen.length)
    .map(([id2, t]) => `<li><a href="#${id2}" data-mal="${id2}">${t}</a></li>`).join('')}</ul></nav>`;
  ut.innerHTML = `<div class="sheet plats" style="${stil('', moder[0], '')}">`
    + `<header><div class="top"><span class="ikon" aria-hidden="true">${ikonFor(moder[0])}</span><h1 tabindex="-1">${SR('Plats ')}${esc(p.namn)}</h1></div>`
    + `<p class="mode">${esc([moder.join(' · '), p.kommun].filter(Boolean).join(' · '))}</p></header>${nav}`
    + '<main class="plats-main">'
    + `<section class="avgangar" aria-labelledby="avg-rubrik"><h2 id="avg-rubrik" tabindex="-1">Avgångar just nu</h2><div id="avg-innehall"><p>Hämtar avgångar …</p></div></section>`
    + `<section class="storningar" aria-labelledby="st-rubrik"><h2 id="st-rubrik" tabindex="-1">Störningar och ändringar</h2><div id="st-innehall"><p>Hämtar störningar …</p></div></section>`
    + linjerHtml(p) + lagenHtml(p)
    + `<section class="service" aria-labelledby="sv-rubrik"><h2 id="sv-rubrik" tabindex="-1">Service på platsen</h2><div id="sv-avbrott"></div><div id="sv-innehall">${serviceHtml(p)}</div></section>`
    + '</main></div>';
  document.title = `${p.namn} – avgångar och linjer (prototyp)`;
  status(`Visar ${p.namn}.`);
  const h1 = ut.querySelector('h1'); if (h1) h1.focus();
  // Snabbnavigering: hashen används för vyn, så länkarna flyttar fokus i stället för att byta hash
  ut.querySelector('.platsnav').addEventListener('click', (e) => {
    const a = e.target.closest('a[data-mal]'); if (!a) return;
    e.preventDefault(); const mal = $(a.dataset.mal); mal.scrollIntoView({ block: 'start' }); mal.focus({ preventScroll: true });
  });
  uppdateraNasta();
  hamtaAvgangar(p);
  hamtaStorningar(p);
  ritaKarta(p);
}

/* Linjer från platsen, med nästa planerade avgång per riktning (GTFS, räknad i bygget per dagtyp) */
function linjerHtml(p) {
  const grupper = {};
  p.linjer.forEach((l) => { const g = (grupper[l.trafikslag] = grupper[l.trafikslag] || {}); (g[l.linje] = g[l.linje] || []).push(l); });
  const delar = Object.entries(grupper).map(([mode, linjer]) => `<div class="lgrupp"><h3>${esc(mode)}</h3><ul class="plain linjelista">`
    + Object.values(linjer).map((rikt) => {
      const l = rikt[0];
      const t = typAv(l.typ).replace(/^tunnelbanans (\S+) linje$/i, (_, f) => f[0].toUpperCase() + f.slice(1) + ' linjen');
      const typ = t && t.toLowerCase() !== mode.toLowerCase() ? `<span class="typ">${esc(t[0].toUpperCase() + t.slice(1))}</span>` : '';
      return `<li style="${stil(l.linje, mode, l.typ)}"><a class="lbadge" href="${hashFor(l.linje, l.r)}">${SR(`Linjetidtabell för ${mode.toLowerCase()} linje `)}${esc(l.linje)}</a>`
        + `<div>${typ}<ul class="plain rikt">` + rikt.map((x) => `<li><a href="${hashFor(x.linje, x.r, x.hpl)}"><span class="pil" aria-hidden="true">→</span>${SR(`Avgångar med linje ${esc(x.linje)} mot `)}${esc(x.mot)}</a>`
          + ` <span class="nasta" data-linje="${esc(x.linje)}" data-r="${esc(x.r)}"></span></li>`).join('') + '</ul></div></li>';
    }).join('') + '</ul></div>').join('');
  return `<section class="platslinjer" aria-labelledby="li-rubrik"><h2 id="li-rubrik" tabindex="-1">Linjer från ${esc(p.namn)}</h2>`
    + `<p class="hjalp">Linjenumret öppnar linjetidtabellen. Riktningen öppnar avgångarna härifrån. Nästa avgång enligt tidtabellen.</p><div class="lgrupper">${delar}</div></section>`;
}

const hhmmMin = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function nastaAvgang(tider, natt) {
  const nu = new Date(), min = nu.getHours() * 60 + nu.getMinutes();
  const igar = new Date(nu); igar.setDate(igar.getDate() - 1);
  const imorgon = new Date(nu); imorgon.setDate(imorgon.getDate() + 1);
  // Vanliga linjer: nattrafik efter midnatt hör till gårdagens trafikdygn. Nattlinjer: natten mot i dag, sedan natten mot i morgon.
  const [fore, nuDag] = natt ? [nu, imorgon] : [igar, nu];
  const sen = (tider[dagtypFor(fore)] || []).find((t) => t >= min + 1440);
  if (sen !== undefined) return { tid: sen, idag: true };
  const idag = tider[dagtypFor(nuDag)] || [];
  const t = idag.find((x) => x >= min);
  if (t !== undefined) return { tid: t, idag: true };
  return { tid: null, inga: !idag.length };
}
function uppdateraNasta() {
  if (!aktuell) return;
  const { p } = aktuell;
  document.querySelectorAll('.platslinjer .nasta').forEach((el) => {
    const l = p.linjer.find((x) => x.linje === el.dataset.linje && String(x.r) === el.dataset.r);
    if (!l || !l.tider) return;
    const n = nastaAvgang(l.tider, l.natt);
    el.textContent = n.tid !== null ? `nästa ${hhmmMin(n.tid)}` : n.inga ? 'går inte i dag' : 'inga fler i dag';
    el.classList.toggle('ingen', n.tid === null);
  });
}
setInterval(() => { if (document.visibilityState === 'visible') uppdateraNasta(); }, 30000);

/* Hållplatslägen grupperade per område (stopområde/delsite), med knapp som visar läget på kartan */
function lagenHtml(p) {
  if (!p.lagen.length) return '';
  const grupper = [];
  p.lagen.forEach((l, i) => { let g = grupper.find((x) => x.namn === l.grupp); if (!g) grupper.push((g = { namn: l.grupp, rader: [] })); g.rader.push([l, i]); });
  const tabeller = grupper.map((g, gi) => {
    const visaNamn = g.rader.some(([l]) => l.namn !== p.namn);
    const rader = g.rader.map(([l, i]) => `<tr data-i="${i}"><th scope="row"><button type="button" class="lagknapp" data-i="${i}" style="${stil(l.linjer[0], l.trafikslag, '')}">`
      + `${l.lage ? esc(l.lage) : '<span aria-hidden="true">–</span>' + SR('Läge utan nummer')}${SR(', visa på kartan')}</button></th>`
      + (visaNamn ? `<td>${esc(l.namn)}</td>` : '') + `<td>${esc(l.linjer.join(', '))}</td></tr>`).join('');
    return `<table class="lagetabell"><caption id="la-cap-${gi}">${esc(g.namn)}</caption><thead><tr><th scope="col">Läge</th>`
      + `${visaNamn ? '<th scope="col">Hållplats</th>' : ''}<th scope="col">Linjer</th></tr></thead><tbody>${rader}</tbody></table>`;
  }).join('');
  return `<section class="lagen" aria-labelledby="la-rubrik"><h2 id="la-rubrik" tabindex="-1">Hållplatslägen</h2><div class="lagen-grid">`
    + `<div id="karta" class="karta" role="region" aria-label="Karta över hållplatslägena vid ${esc(p.namn)}. Samma uppgifter finns i tabellerna."></div>`
    + `<div class="block lagen-block" role="region" tabindex="0" aria-label="Lägen och linjer">${tabeller}</div></div></section>`;
}

async function hamtaJson(url, opt) {
  const r = await fetch(url, opt);
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

/* Realtidsavgångar (SL Transport-API). Hämtas om varje minut medan sidan visas, utan uppläsning. */
async function hamtaAvgangar(p) {
  const box = $('avg-innehall');
  if (!p.site) { box.innerHTML = '<p>Realtidsavgångar finns inte för den här platsen.</p>'; return; }
  let d;
  try { d = await hamtaJson(`${SL_TRANSPORT}/sites/${p.site}/departures?forecast=60`); }
  catch (e) { if (box.isConnected) box.innerHTML = '<p>Kunde inte hämta avgångarna just nu.</p>'; return; }
  if (!box.isConnected) return;
  // Bara platsens egna stopområden (en site kan dela stopområden med grannplatser)
  const omr = new Set(p.lagen.map((l) => Number(l.id.slice(7, 13))));
  const grupp = {}; p.lagen.forEach((l) => { grupp[`${Number(l.id.slice(7, 13))}|${l.lage}`] = l.grupp; });
  const flera = new Set(p.lagen.map((l) => l.grupp)).size > 1;
  let avg = (d.departures || []).filter((x) => x.line);
  if (omr.size && avg.some((x) => x.stop_area && omr.has(x.stop_area.id))) avg = avg.filter((x) => !x.stop_area || omr.has(x.stop_area.id));
  aktuell && (aktuell.avbrott.stopp = d.stop_deviations || []) && visaAvbrott();
  const nu = new Date().toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
  const info = `<p class="uppd">Uppdaterad ${nu}. Uppdateras varje minut. <span class="rtforklaring">${REALTID_IKON} = realtid, övriga enligt tidtabell.</span></p>`;
  if (!avg.length) { box.innerHTML = info + '<p>Inga avgångar den närmaste timmen.</p>'; }
  else {
    const grupper = {};
    avg.forEach((x) => { const m = API_MODE[x.line.transport_mode] || 'Övrigt'; (grupper[m] = grupper[m] || []).push(x); });
    box.innerHTML = info + Object.entries(grupper).map(([mode, lista2], gi) => {
      const rader = lista2.slice(0, 12).map((x) => {
        const linje = x.line.designation || String(x.line.id);
        const finns = index && tabellLinje(linje);
        const nr = finns ? `<a class="lbadge" href="${hashFor(finns, '')}">${SR('Linjetidtabell för linje ')}${esc(linje)}</a>` : `<span class="lbadge">${esc(linje)}</span>`;
        const realtid = !!(x.journey && x.journey.prediction_state);
        const installd = x.state === 'CANCELLED';
        const tid = installd ? `<s aria-hidden="true">${esc(klock(x.scheduled))}</s>${SR(`Avgång ${klock(x.scheduled)} är inställd.`)} <b>Inställd</b>`
          : `${realtid ? REALTID_IKON : ''}${esc(x.display || klock(x.expected || x.scheduled))}${SR(realtid ? ', realtid' : ', enligt tidtabell')}`;
        const avv = (x.deviations || []).map((v) => v.message).filter(Boolean);
        const lage = (x.stop_point && x.stop_point.designation) || '';
        const g = flera && x.stop_area && grupp[`${x.stop_area.id}|${lage}`];
        const del = g && g.includes(' – ') ? g.split(' – ')[1] : '';
        return `<tr style="${stil(linje, mode, x.line.group_of_lines || '')}"><td>${nr}</td><th scope="row">${esc(x.destination || '')}${avv.length ? `<span class="avvik">${esc(avv[0])}</span>` : ''}</th>`
          + `<td>${esc(lage)}${del ? `<span class="del">${esc(del)}</span>` : ''}</td><td class="tid${realtid ? ' realtid' : ''}">${tid}</td></tr>`;
      }).join('');
      return `<div class="block" role="region" tabindex="0" aria-labelledby="avg-cap-${gi}"><table class="avgtabell"><caption id="avg-cap-${gi}">${esc(mode)}</caption>`
        + '<thead><tr><th scope="col">Linje</th><th scope="col">Mot</th><th scope="col">Läge</th><th scope="col">Avgår</th></tr></thead>'
        + `<tbody>${rader}</tbody></table></div>`;
    }).join('');
  }
  uppdateraNasta();
  clearTimeout(platsTimer);
  platsTimer = setTimeout(function igen() {
    if (!box.isConnected) return;
    if (document.visibilityState === 'visible') hamtaAvgangar(p); else platsTimer = setTimeout(igen, 60000);
  }, 60000);
}

/* Linjenummer som färgade märken, länkade när linjen finns i tidtabellerna */
function linjemarken(linjer) {
  const sedda = new Set();
  return linjer.filter((l) => l.designation && !sedda.has(l.designation) && sedda.add(l.designation)).map((l) => {
    const mode = API_MODE[l.transport_mode] || 'Buss';
    const st = stil(l.designation, mode, l.group_of_lines || l.name || '');
    const tl = index && tabellLinje(l.designation);
    return tl
      ? `<a class="lbadge" style="${st}" href="${hashFor(tl, '')}">${SR('Linje ')}${esc(l.designation)}</a>`
      : `<span class="lbadge" style="${st}">${SR('Linje ')}${esc(l.designation)}</span>`;
  }).join(' ');
}

/* Störningar (SL Deviations-API), aktuella och kommande. Hiss- och rulltrappsmeddelanden visas under Service. */
async function hamtaStorningar(p) {
  const box = $('st-innehall');
  if (!p.site) { box.innerHTML = '<p>Störningsinformation finns inte för den här platsen.</p>'; return; }
  let d;
  try { d = await hamtaJson(`${SL_STORNING}?site=${p.site}&future=true`); }
  catch (e) { if (box.isConnected) box.innerHTML = '<p>Kunde inte hämta störningsinformationen just nu.</p>'; return; }
  if (!box.isConnected) return;
  const nu = Date.now();
  const msg = (Array.isArray(d) ? d : []).map((m) => {
    const v = (m.message_variants || []).find((x) => x.language === 'sv') || (m.message_variants || [])[0] || {};
    const pub = m.publish || {};
    return { rubrik: (v.header || '').trim(), text: (v.details || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim(),
      fran: pub.from, till: pub.upto, prio: (m.priority && m.priority.importance_level) || 0,
      anlaggning: (m.categories || []).some((c) => c && c.group === 'FACILITY'),
      linjer: (m.scope && m.scope.lines) || [] };
  }).filter((m) => (m.rubrik || m.text) && !(m.till && Date.parse(m.till) < nu)).sort((a, b) => b.prio - a.prio);
  aktuell.avbrott.storning = msg.filter((m) => m.anlaggning && !(m.fran && Date.parse(m.fran) > nu));
  visaAvbrott();
  const vanliga = msg.filter((m) => !m.anlaggning);
  const nuvarande = vanliga.filter((m) => !(m.fran && Date.parse(m.fran) > nu));
  const kommande = vanliga.filter((m) => m.fran && Date.parse(m.fran) > nu).sort((a, b) => Date.parse(a.fran) - Date.parse(b.fran));
  const post = (m) => `<li><h3>${esc(m.rubrik || 'Meddelande')}</h3>`
    + (m.linjer.length ? `<p class="berorda"><span class="sr-only">Gäller </span>${linjemarken(m.linjer)}</p>` : '')
    + (m.text ? m.text.split('\n\n').map((t) => `<p>${esc(t)}</p>`).join('') : '')
    + (m.fran ? `<p class="giltig">${Date.parse(m.fran) > nu ? 'Gäller från' : 'Från'} ${esc(tidpunktText(m.fran))}${m.till ? ` till ${esc(tidpunktText(m.till))}` : ''}.</p>` : '') + '</li>';
  box.innerHTML = (nuvarande.length ? `<ul class="plain storlista">${nuvarande.map(post).join('')}</ul>` : '<p>Inga kända störningar på platsen just nu.</p>')
    + (kommande.length ? `<details class="kommande"><summary>Kommande ändringar (${kommande.length})</summary><ul class="plain storlista">${kommande.map(post).join('')}</ul></details>` : '');
}

/* Hissar och rulltrappor ur funktion: störningar i kategorin anläggning och hållplatsmeddelanden från avgångarna.
   Ett hållplatsmeddelande som börjar med en annan plats namn ("Gamla stan: Hissen …") gäller den platsen och hoppas över. */
function visaAvbrott() {
  const box = $('sv-avbrott'); if (!box || !aktuell) return;
  const { p, avbrott } = aktuell;
  const namn = [p.namn, ...(p.alias || [])].map(foldSv);
  const stopp = (avbrott.stopp || []).map((s) => (s.message || '').trim()).filter((t) => /hiss|rulltrapp/i.test(t)).filter((t) => {
    const m = t.match(/^([^:]{2,40}):/); return !m || namn.includes(foldSv(m[1]));
  });
  const poster = [...avbrott.storning.map((m) => m.rubrik + (m.text ? ` ${m.text}` : '')), ...stopp];
  const unika = [...new Set(poster)];
  box.innerHTML = unika.length ? `<div class="avbrott"><h3>Ur funktion just nu</h3><ul>${unika.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : '';
}

/* Karta (Leaflet + OpenStreetMap, kluster med Leaflet.markercluster) – kompletterar tabellerna med samma uppgifter */
function laddaSkript(src) {
  return new Promise((ok, fel) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = fel; document.head.appendChild(s); });
}
function laddaCss(href) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l); }
function laddaLeaflet() {
  if (!laddaLeaflet.p) {
    laddaCss(LEAFLET + 'leaflet.min.css'); laddaCss(KLUSTER + 'MarkerCluster.css'); laddaCss(KLUSTER + 'MarkerCluster.Default.css');
    laddaLeaflet.p = (window.L ? Promise.resolve() : laddaSkript(LEAFLET + 'leaflet.min.js'))
      .then(() => (window.L.markerClusterGroup ? null : laddaSkript(KLUSTER + 'leaflet.markercluster.js').catch(() => null)))
      .then(() => window.L);
  }
  return laddaLeaflet.p;
}

async function ritaKarta(p) {
  const el = $('karta'); if (!el) return;
  let L;
  try { L = await laddaLeaflet(); } catch (e) { el.innerHTML = '<p class="hjalp">Kartan kunde inte laddas. Lägena finns i tabellerna.</p>'; return; }
  if (!el.isConnected) return;
  const karta = L.map(el, { scrollWheelZoom: false, keyboardPanDelta: 60 });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(karta);
  karta.attributionControl.setPrefix(false);
  const kluster = L.markerClusterGroup
    ? L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 28, disableClusteringAtZoom: 18, spiderfyOnMaxZoom: false })
    : L.layerGroup();
  const markorer = p.lagen.map((l, i) => {
    const bg = fargFor(l.linjer[0], l.trafikslag, '');
    const ikon = L.divIcon({ className: 'lage-ikon', html: `<span style="background:${bg};color:${textFarg(bg)}">${esc(l.lage || '•')}</span>`, iconSize: [28, 28] });
    const m = L.marker([l.lat, l.lon], { icon: ikon, keyboard: false, title: `${l.grupp}, läge ${l.lage || ''}: ${l.linjer.join(', ')}` })
      .bindTooltip(`<b>${esc(l.grupp)}${l.lage ? `, läge ${esc(l.lage)}` : ''}</b><br>${esc(l.linjer.join(', '))}`);
    m.on('click', () => markeraLage(i, false));
    kluster.addLayer(m);
    return m;
  });
  kluster.addLayer && karta.addLayer(kluster);
  const pkt = p.lagen.map((l) => [l.lat, l.lon]);
  if (pkt.length > 1) karta.fitBounds(pkt, { padding: [30, 30], maxZoom: 18 }); else karta.setView(pkt[0] || [p.lat, p.lon], 17);
  aktuell.karta = karta; aktuell.kluster = kluster; aktuell.markorer = markorer; aktuell.servicelager = {};
  // Tabell -> karta: peka på eller fokusera en rad framhäver markören, knappen zoomar till den
  const tab = document.querySelector('.lagen-block');
  tab.addEventListener('mouseover', (e) => { const tr = e.target.closest('tr[data-i]'); if (tr) framhav(Number(tr.dataset.i)); });
  tab.addEventListener('focusin', (e) => { const tr = e.target.closest('tr[data-i]'); if (tr) framhav(Number(tr.dataset.i)); });
  tab.addEventListener('click', (e) => { const b = e.target.closest('.lagknapp'); if (b) markeraLage(Number(b.dataset.i), true); });
  // Service på kartan: knapparna i servicelistan visar och döljer kategorierna
  const sv = document.querySelector('.servicelista');
  if (sv) sv.addEventListener('click', (e) => { const b = e.target.closest('button[data-kat]'); if (b) vaxlaService(Number(b.dataset.kat), b); });
}

function framhav(i) {
  if (!aktuell || !aktuell.markorer) return;
  aktuell.markorer.forEach((m, k) => { const e = m.getElement && m.getElement(); if (e) e.classList.toggle('aktiv', k === i); });
  document.querySelectorAll('.lagetabell tr[data-i]').forEach((tr) => tr.classList.toggle('aktiv', Number(tr.dataset.i) === i));
}

function markeraLage(i, franTabell) {
  if (!aktuell || !aktuell.markorer) return;
  const m = aktuell.markorer[i];
  const visa = () => { framhav(i); m.openTooltip(); };
  if (franTabell) {
    $('karta').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (aktuell.kluster.zoomToShowLayer) aktuell.kluster.zoomToShowLayer(m, visa); else { aktuell.karta.setView(m.getLatLng(), 18); visa(); }
    status(`Läge ${aktuell.p.lagen[i].lage || 'utan nummer'} visas på kartan.`);
  } else {
    visa();
    const tr = document.querySelector(`.lagetabell tr[data-i="${i}"]`); if (tr) tr.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

const SERVICE_TECKEN = ['H', 'R', 'WC', 'B', 'B', 'V', '+', 'C', 'P', '$'];
function vaxlaService(k, knapp) {
  const { karta, p } = aktuell; if (!karta) return;
  const pa = knapp.getAttribute('aria-pressed') !== 'true';
  knapp.setAttribute('aria-pressed', String(pa));
  if (!aktuell.servicelager[k]) {
    const namn = p.service.kategorier[k];
    aktuell.servicelager[k] = L.layerGroup(p.service.punkter.filter(([kk]) => kk === k).map(([, la, lo]) =>
      L.marker([la, lo], { keyboard: false, title: namn, icon: L.divIcon({ className: 'service-ikon', html: `<span>${SERVICE_TECKEN[k] || '•'}</span>`, iconSize: [22, 22] }) })
        .bindTooltip(esc(namn))));
  }
  if (pa) { aktuell.servicelager[k].addTo(karta); karta.fitBounds(L.featureGroup([...aktuell.markorer, ...aktuell.servicelager[k].getLayers()]).getBounds(), { padding: [30, 30], maxZoom: 18 }); }
  else karta.removeLayer(aktuell.servicelager[k]);
}

/* Service: SL publicerar inte serviceutbud som öppen data. Bygget hämtar det ur OpenStreetMap (bygg/service.py). */
function serviceHtml(p) {
  const sv = p.service;
  if (!sv) return '<p>Uppgifter om service saknas just nu.</p>';
  const antal = {}; (sv.punkter || []).forEach(([k]) => { antal[k] = (antal[k] || 0) + 1; });
  const kat = Object.keys(antal).map(Number).sort((a, b) => a - b);
  const karta = p.lagen.length > 0;
  return (kat.length ? `<ul class="plain servicelista">${kat.map((k) => `<li>${karta
      ? `<button type="button" class="servknapp" data-kat="${k}" aria-pressed="false"><span class="service-ikon" aria-hidden="true"><span>${SERVICE_TECKEN[k] || '•'}</span></span>${esc(sv.kategorier[k])}${antal[k] > 1 ? ` <span class="antal">(${antal[k]})</span>` : ''}</button>`
      : `${esc(sv.kategorier[k])}${antal[k] > 1 ? ` <span class="antal">(${antal[k]})</span>` : ''}`}</li>`).join('')}</ul>`
    + (karta ? '<p class="hjalp">Välj en sort för att visa den på kartan.</p>' : '')
    : '<p>Ingen service registrerad i närheten.</p>')
    + `<p class="hjalp">Inom ${sv.r} meter från hållplatslägena. Uppgifterna kommer från OpenStreetMap (hämtade ${esc(sv.hamtad)}) och kan vara ofullständiga – SL publicerar inte serviceutbudet som öppen data.</p>`;
}
