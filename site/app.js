'use strict';
/* Prototyp: linjetidtabell och hållplatstidtabell räknas fram i webbläsaren från data/linjer/<linje>_<riktning>.json.
   Markup och CSS är desamma som i tidtabell_v8.py (WCAG-granskade). */

// SL:s linjefärger. Textfärgen (vit/svart) väljs efter kontrast, så att badges och band klarar 4,5:1.
const FARG = { Buss: '#12151a', 'Pendelbåt': '#00a0d6', 'Båt': '#00a0d6', Tunnelbana: '#0071b9', 'Pendeltåg': '#ec619f', 'Spårvagn': '#66727a', Lokalbana: '#66727a' };
const LINJEFARG = [
  [/röd/, '#d71d24'], [/grön/, '#148541'], [/blå linje/, '#0071b9'], [/roslagsbanan/, '#8f509d'], [/saltsjöbanan/, '#00a0a0'],
  [/tvärbanan/, '#e07b00'], [/lidingöbanan/, '#9c5426'], [/nockebybanan/, '#5e6a71'], [/spårväg city/, '#66727a'],
];
const TBANA = { 10: 'blå linje', 11: 'blå linje', 13: 'röd', 14: 'röd', 17: 'grön', 18: 'grön', 19: 'grön' };
function fargFor(linje, trafikslag, typ = '') {
  const t = String(typ || '').toLowerCase();
  if (trafikslag === 'Buss') return FARG.Buss;   // alla bussar lika
  if (trafikslag === 'Tunnelbana' && TBANA[linje]) return LINJEFARG.find(([re]) => re.test(TBANA[linje]))[1];
  const m = LINJEFARG.find(([re]) => re.test(t));
  return m ? m[1] : FARG[trafikslag] || FARG.Buss;
}
function textFarg(hex) {
  const l = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const L = 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
  return 1.05 / (L + 0.05) >= 4.5 ? '#fff' : '#12151a';
}
const stil = (linje, trafikslag, typ) => { const bg = fargFor(linje, trafikslag, typ); return `--mode:${bg};--modetext:${textFarg(bg)}`; };
const MAN = ['', 'januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];
const DAGTYP = [['MF', 'Måndag–fredag'], ['L', 'Lördag'], ['S', 'Söndag och helgdag']];
// Nattlinjer redovisas per natt (bygget lägger turen på natten mot dagen efter kvällen den startar)
const NATTYP = [['MF', 'Natt mot måndag–fredag'], ['L', 'Natt mot lördag'], ['S', 'Natt mot söndag och helgdag']];
const dagtyper = (d) => (d.natt ? NATTYP : DAGTYP);
const ORDTAL = { 2: 'andra', 3: 'tredje', 4: 'fjärde', 5: 'femte' };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SR = (t) => `<span class="sr-only">${t}</span>`;
const $ = (id) => document.getElementById(id);

const cache = new Map();
function hamta(url) {
  if (!cache.has(url)) cache.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); }));
  return cache.get(url);
}

// Tider i datan är sekunder efter midnatt på trafikdygnet; som i tidtabell_v8.py visas timme:minut (sekunderna stryks).
function hhmm(s) { const m = Math.floor(s / 60); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }
function datumText(s) { const [y, m, d] = s.split('-').map(Number); return [`${d} ${MAN[m]}`, y]; }
function giltighet(g) {
  const [a, ay] = datumText(g.fran), [b, by] = datumText(g.till);
  return ay === by ? `${a}–${b} ${ay}` : `${a} ${ay}–${b} ${by}`;
}
const tidVid = (c) => (c[2] != null ? c[2] : c[1]);          // avgång, annars ankomst
const anmText = (d, k) => esc(d.anm[k].replace(/\.$/, ''));

function median(v) { const s = [...v].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; }

// Linjetyp från GTFS (route_desc): blåbuss, Närtrafiken, Ersättningsbuss, tunnelbanans röda linje …
const typAv = (t) => (/^\s*blåbuss\s*$/i.test(t || '') ? '' : (t || '').trim());   // blåbuss kommuniceras inte
function linjetyp(d) {
  const t = typAv(d.typ);
  if (!t || t.toLowerCase() === d.trafikslag.toLowerCase()) return '';
  const m = t.match(/^tunnelbanans (\S+) linje$/i);
  if (m) return `${m[1][0].toUpperCase()}${m[1].slice(1)} linjen`;
  return t[0].toUpperCase() + t.slice(1);
}
// Enkla trafikslagssymboler (egna, generiska) i ljusblå ruta som i SL:s tryckta tidtabeller. Rent dekorativa.
const IKON = {
  buss: '<path d="M7 5h18a3 3 0 0 1 3 3v15a2 2 0 0 1-2 2h-1v2h-4v-2h-10v2H7v-2H6a2 2 0 0 1-2-2V8a3 3 0 0 1 3-3zm0 4v7h18V9zm1 10.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0zm13 0a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0z"/>',
  spar: '<path d="M10 4h12a4 4 0 0 1 4 4v13a3 3 0 0 1-3 3l3 4h-3l-2.5-3.5h-9L9 28H6l3-4a3 3 0 0 1-3-3V8a4 4 0 0 1 4-4zm-1 5v6h14V9zm1 10a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0zm9 0a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0z"/>',
  bat: '<path d="M14 5h4v4h5l2 6H7l2-6h5zM5 17h22l-3 7H8zm-1 9c2 0 3-1 4-1s2 1 4 1 3-1 4-1 2 1 4 1 3-1 4-1 2 1 4 1v2c-2 0-3-1-4-1s-2 1-4 1-3-1-4-1-2 1-4 1-3-1-4-1-2 1-4 1z"/>',
};
const ikonFor = (mode) => `<svg viewBox="0 0 32 32" width="32" height="32" focusable="false">${mode === 'Buss' ? IKON.buss : mode === 'Pendelbåt' ? IKON.bat : IKON.spar}</svg>`;
const BYTE = { T: 'tunnelbana', J: 'pendeltåg', L: 'spårväg eller lokalbana' };
const byteText = (b) => { const n = b.map((x) => BYTE[x]); return 'byte till ' + (n.length > 1 ? n.slice(0, -1).join(', ') + ' och ' + n[n.length - 1] : n[0]); };

function huvud(d, h1, band, farg, fore = '') {
  return `<div class="sheet" style="${farg}"><header><div class="top"><span class="ikon" aria-hidden="true">${ikonFor(d.trafikslag)}</span>`
    + `${fore}<h1 tabindex="-1">${h1}</h1></div><p class="mode">${band}</p></header>`;
}
function fot(d) { return `<footer><p>Giltig ${d.natt ? 'nätterna mot ' : ''}${giltighet(d.giltig)}</p><p>Linje ${esc(d.linje)}</p></footer></div>`; }
function avvikande(d) {
  return d.allmant.length ? `<section aria-labelledby="avvikande"><h2 id="avvikande">Avvikande trafik</h2>${d.allmant.map((x) => `<p>${esc(x)}</p>`).join('')}</section>` : '';
}
function anmarkningar(d, nycklar) {
  const k = [...nycklar].sort();
  return k.length ? `<section class="anm-sek${k.length > 3 ? ' manga' : ''}" aria-labelledby="anmarkningar"><h2 id="anmarkningar">Anmärkningar</h2><p class="anm-hjalp">Avmarkera en anmärkning för att tona ned de turerna i tabellen.</p>`
    + k.map((x) => `<p class="anmval"><label><input type="checkbox" data-anmval="${x}" checked><b>${x}</b>&nbsp;&nbsp;${esc(d.anm[x])}</label></p>`).join('') + '</section>' : '';
}

/* ---------------- Linjetidtabell ---------------- */
// Turerna sorteras på tiden vid den hållplats flest turer stannar vid (för pendeltåg Stockholm City), inte vid
// turens första hållplats: en tur som börjar längre in på linjen hamnar då där den passerar, som i SL:s tryckta tabeller.
// Turer som inte stannar där får en uppskattad tid (mediantiden från deras första gemensamma hållplats).
function sorteraTurer(js) {
  if (js.length < 2) return js;
  const n = {}; js.forEach((t) => new Set(t.c.map((c) => c[0])).forEach((i) => { n[i] = (n[i] || 0) + 1; }));
  const ref = Number(Object.keys(n).reduce((a, b) => (n[b] > n[a] ? b : a)));
  const diff = {};
  js.forEach((t) => {
    const r = t.c.find((c) => c[0] === ref); if (!r) return;
    t.c.forEach((c) => { (diff[c[0]] = diff[c[0]] || []).push(tidVid(r) - tidVid(c)); });
  });
  const tid = (t) => {
    const r = t.c.find((c) => c[0] === ref); if (r) return tidVid(r);
    const c = t.c.find((x) => diff[x[0]]); return c ? tidVid(c) + median(diff[c[0]]) : tidVid(t.c[0]);
  };
  return js.map((t) => [tid(t), t]).sort((a, b) => a[0] - b[0] || tidVid(a[1].c[0]) - tidVid(b[1].c[0])).map((x) => x[1]);
}

function linjetabell(d, lankHpl) {
  const mode = d.trafikslag, farg = stil(d.linje, mode, d.typ);
  const namn = (i) => d.hpl[i].namn;
  const rader = d.hpl.map((h, i) => ({ ...h, i })).filter((h) => h.rad);
  const radnamn = new Set(rader.map((r) => r.namn));
  const rubrik = d.ring ? `${namn(0)}–${d.vand}–${namn(0)}` : `${namn(0)}–${d.mot}`;
  const antal = {};
  const etikett = rader.map((r, ri) => {
    antal[r.namn] = (antal[r.namn] || 0) + 1;
    let extra = antal[r.namn] > 1 ? ` (${ORDTAL[antal[r.namn]] || antal[r.namn] + ':e'} gången)` : '';
    if (ri === rader.length - 1) extra += ', ankomst';
    if (r.bara) extra += r.bara === 'av' ? ', endast avstigning' : ', endast påstigning';
    return esc(r.namn) + (r.bara ? `<span class="bara" aria-hidden="true">${r.bara === 'av' ? '↓' : '↑'}</span>` : '') + (extra ? SR(extra) : '');
  });
  const turRubrik = (t) => {
    const f = t.c[0], l = t.c[t.c.length - 1];
    return `Avgång ${hhmm(tidVid(f))} från ${esc(namn(f[0]))}, ankomst till ${esc(namn(l[0]))} ${hhmm(l[1] != null ? l[1] : tidVid(l))}`
      + (t.a || []).map((k) => `. Anmärkning ${k}: ${anmText(d, k)}`).join('');
  };
  const anvAnm = new Set();
  const sektioner = [];
  dagtyper(d).forEach(([kod, dn], di) => {
    const turer = sorteraTurer(d.turer.filter((t) => t.d.includes(kod)));
    if (!turer.length) return;
    const nblock = Math.ceil(turer.length / 20), block = [];
    for (let k = 0, bi = 1; k < turer.length; k += 20, bi++) {
      const js = turer.slice(k, k + 20);
      const trs = rader.map((r, ri) => {
        const celler = js.map((t) => {
          const c = t.c.find((x) => x[0] === r.i);
          const at = t.a ? ` data-anm="${t.a.join('')}"` : '';
          if (c) return `<td${at}>${hhmm(tidVid(c))}</td>`;
          const forsta = t.c[0][0], sista = t.c[t.c.length - 1][0];
          return r.i < forsta || r.i > sista ? `<td${at}>${SR('Går inte hit')}</td>`
            : `<td class="dash"${at}><span aria-hidden="true">—</span>${SR('Stannar inte')}</td>`;
        }).join('');
        return `<tr><th scope="row">${etikett[ri]}</th>${celler}</tr>`;
      });
      if (js.some((t) => t.a)) {
        js.forEach((t) => (t.a || []).forEach((k) => anvAnm.add(k)));
        trs.unshift(`<tr class="anm"><th scope="row">Anmärkning</th>${js.map((t) => (t.a ? `<td data-anm="${t.a.join('')}">${t.a.join('')}</td>` : `<td>${SR('Ingen')}</td>`)).join('')}</tr>`);
      }
      const cid = `dag${di + 1}-b${bi}`;
      const cap = `${mode} linje ${esc(d.linje)} ${esc(rubrik)}. ${dn}: turer som startar ${hhmm(tidVid(js[0].c[0]))} till och med ${hhmm(tidVid(js[js.length - 1].c[0]))}.${nblock > 1 ? ` Del ${bi} av ${nblock}.` : ''}`;
      block.push(`<div class="block" role="region" tabindex="0" aria-labelledby="${cid}"><p class="blockdag" aria-hidden="true">${dn}, forts.</p><table data-dag="${kod}"><caption id="${cid}" class="sr-only">${cap}</caption>`
        + `<thead><tr><th>${SR('Hållplats')}</th>${js.map((t) => `<th data-t="${tidVid(t.c[0])}"${t.a ? ` data-anm="${t.a.join('')}"` : ''}><span class="sr-only nu-sr"></span>${SR(turRubrik(t))}<span class="sr-only avm-sr"></span></th>`).join('')}</tr></thead><tbody>${trs.join('')}</tbody></table></div>`);
    }
    sektioner.push(`<section class="day" aria-labelledby="dag${di + 1}"><h2 class="dayband" id="dag${di + 1}">${dn}</h2>`
      + `<p class="small">Alla hållplatser visas ovan</p>${block.join('')}</section>`);
  });
  // Linjediagram (unika namn i ordning)
  const diagram = [], byten = {}, hplIndex = {};
  d.hpl.forEach((h, k) => {
    if (!diagram.includes(h.namn)) { diagram.push(h.namn); byten[h.namn] = h.byte || []; }
    if (h.avg && !(h.namn in hplIndex)) hplIndex[h.namn] = k;   // första läget där man kan stiga på
  });
  const allaByten = new Set(Object.values(byten).flat());
  const li = diagram.map((n, i) => {
    const cs = [], extra = [], b = byten[n];
    if (i === 0) { cs.push('slut', 'forst'); extra.push('första hållplats'); }
    if (i === diagram.length - 1) { cs.push('slut', 'sist'); extra.push('sista hållplats'); }
    if (radnamn.has(n)) cs.push('fet');
    if (!d.allaRader && radnamn.has(n)) extra.push('finns i tidtabellen');
    if (b.length) extra.push(byteText(b));
    const h = d.hpl.find((x) => x.namn === n) || {};
    const mark = (h.bara ? `<span class="bara" aria-hidden="true">${h.bara === 'av' ? '↓' : '↑'}</span>` : '') + (h.vissa ? '<span class="vissa" aria-hidden="true">*</span>' : '');
    if (h.bara) extra.push(h.bara === 'av' ? 'endast avstigning' : 'endast påstigning');
    if (h.vissa) extra.push('trafikeras endast av vissa turer');
    const ikoner = b.length ? `<span class="byte" aria-hidden="true">${b.map((x) => `<i>${x}</i>`).join('')}</span>` : '';
    const inre = `${esc(n)}${extra.length ? SR(', ' + extra.join(', ')) : ''}`;
    // Namnet länkar till hållplatstabellen (inte sista hållplatsen, där ingen kan stiga på)
    const namn = n in hplIndex ? `<a class="namn" href="${lankHpl(hplIndex[n])}">${inre}</a>` : `<span class="namn">${inre}</span>`;
    return `<li class="${cs.join(' ')}">${namn.replace(/<\/(a|span)>$/, `${mark}</$1>`)}${ikoner}</li>`;
  }).join('');
  const forkl = `<section aria-labelledby="forklaring"><h2 id="forklaring">Förklaring</h2>`
    + (d.allaRader ? '' : `<p>Alla hållplatser för linje ${esc(d.linje)} mot ${esc(d.mot)} finns ovan. Hållplatsnamn i fet stil förekommer i tidtabellen nedan.</p>`)
    + `<p>Tiderna avser tidigast möjliga avgångstid.</p><p><span aria-hidden="true">—&nbsp;&nbsp;Stannar inte</span>${SR('Ett streck i tabellen betyder att turen inte stannar vid hållplatsen.')}</p>`
    + (d.hpl.some((h) => h.bara === 'av') ? '<p><span class="bara" aria-hidden="true">↓</span>&nbsp;&nbsp;Stannar endast för avstigning</p>' : '')
    + (d.hpl.some((h) => h.bara === 'på') ? '<p><span class="bara" aria-hidden="true">↑</span>&nbsp;&nbsp;Stannar endast för påstigning</p>' : '')
    + (d.hpl.some((h) => h.vissa) ? '<p><span class="vissa" aria-hidden="true">*</span>&nbsp;&nbsp;Trafikeras endast av vissa turer</p>' : '')
    + ['T', 'J', 'L'].filter((x) => allaByten.has(x)).map((x) => `<p class="bytesrad"><span class="byte" aria-hidden="true"><i>${x}</i></span>Byte till ${BYTE[x]}</p>`).join('')
    + '</section>';
  return {
    linje: true,
    titel: `Tidtabell för ${mode.toLowerCase()} linje ${d.linje}: ${rubrik}`,
    html: huvud(d, `<span class="nr"><span class="sr-only">${mode} linje </span>${esc(d.linje)}</span><span>&nbsp;${esc(rubrik)}</span>`, mode + (linjetyp(d) ? ` · ${esc(linjetyp(d))}` : ''), farg)
      + `<main><div class="overdel${diagram.length <= 14 ? ' kort' : ''}"><section aria-labelledby="strackning"><h2 id="strackning" class="sr-only">Linjens hållplatser i ordning. Välj en hållplats för att se avgångarna därifrån.</h2><div class="diagram-scroll" role="region" aria-labelledby="strackning"><ol class="linjediagram${diagram.length > 34 ? ' manga' : ''}">${li}</ol></div></section>`
      + `<div class="info">${forkl}${avvikande(d)}${anmarkningar(d, anvAnm)}</div></div><div id="tider">${sektioner.join('')}</div></main>` + fot(d),
  };
}

/* ---------------- Hållplatstidtabell ---------------- */
function hallplatstabell(d, i, lankHpl, lankLinje) {
  const mode = d.trafikslag, farg = stil(d.linje, mode, d.typ), hpl = d.hpl[i].namn;
  const restider = new Map();
  const avg = [];
  for (const t of d.turer) {
    const n = t.c.findIndex((c) => c[0] === i && c[2] != null);
    if (n < 0 || n === t.c.length - 1) continue;
    const t0 = t.c[n][2];
    for (const c of t.c.slice(n + 1)) {
      const x = c[1] != null ? c[1] : c[2];
      if (!restider.has(c[0])) restider.set(c[0], []);
      // En tur som går flera dagtyper räknas en gång per dagtyp, som i tidtabell_v8.py.
      for (let k = 0; k < t.d.length; k++) restider.get(c[0]).push(Math.round((x - t0) / 60));
    }
    avg.push({ t: t0, d: t.d, skylt: d.skyltar[t.c[n][3]], a: t.a });
  }
  // Vanligaste destinationen är "mot", övriga får bokstav a, b, c …
  const skyltAntal = {};
  avg.forEach((a) => { skyltAntal[a.skylt] = (skyltAntal[a.skylt] || 0) + 1; });
  const skyltOrd = Object.keys(skyltAntal).sort((a, b) => skyltAntal[b] - skyltAntal[a]);
  const mot = skyltOrd[0] || d.mot;
  // Andra destinationer än den vanliga blir anmärkningar ("Går till …") med nästa lediga bokstav.
  const anm = { ...d.anm }, skyltAnm = {};
  let nasta = 'A'.charCodeAt(0);
  skyltOrd.slice(1).forEach((sk) => {
    while (anm[String.fromCharCode(nasta)]) nasta++;
    const k = String.fromCharCode(nasta); anm[k] = `Går till ${sk}.`; skyltAnm[sk] = k;
  });
  const da = { ...d, anm };
  avg.forEach((a) => { a.k = [...(a.a || []), skyltAnm[a.skylt]].filter(Boolean).sort(); });
  const anvAnm = new Set(avg.flatMap((a) => a.k));
  const grupper = dagtyper(d).map(([kod, dn]) => [dn, avg.filter((a) => a.d.includes(kod)).sort((a, b) => a.t - b.t), kod]).filter(([, v]) => v.length);
  if (!grupper.length) return { titel: hpl, html: `<p class="status">Inga avgångar från ${esc(hpl)} med linje ${esc(d.linje)}.</p>` };
  const timmar = [...new Set(avg.map((a) => Math.floor(a.t / 3600)))].sort((a, b) => a - b);
  // En avgång: minuttal + anmärkningsbokstav synligt, hela tiden och anmärkningen uppläst
  const avgang = (a, hh) => {
    const mm = String(Math.floor(a.t / 60) % 60).padStart(2, '0');
    const syn = `<span class="m">${mm}</span>` + (a.k.length ? `<sup>${a.k.join('')}</sup>` : '');
    const tal = `${hh}:${mm}` + a.k.map((k) => `, anmärkning ${k}: ${anmText(da, k)}`).join('') + '.';
    return `<span class="avg" data-t="${a.t}"${a.k.length ? ` data-anm="${a.k.join('')}"` : ''}><span class="sr-only nu-sr"></span><span aria-hidden="true">${syn}</span>${SR(tal)}</span>`;
  };
  const cell = (lista, kod, h, hh) => {
    const deps = lista.filter((a) => Math.floor(a.t / 3600) === h);
    return deps.length ? `<td data-dag="${kod}">${deps.map((a) => avgang(a, hh)).join(' ')}</td>` : `<td data-dag="${kod}">${SR('Inga avgångar')}</td>`;
  };
  const timRubrik = (hh) => `<th scope="row"><span aria-hidden="true">${hh}</span>${SR('Klockan ' + hh)}</th>`;
  const alla = []; for (let h = timmar[0]; h <= timmar[timmar.length - 1]; h++) alla.push(h);
  let tabell, tryck = null;
  if (tabellstil() === 'klassisk') {
    // Som SL:s tryckta stolptidtabeller: en tabell per dagtyp, alla timmar från första till sista, inga rutnät
    const block = grupper.map(([dn, lista, kod]) => {
      const rader = alla.map((h) => { const hh = String(h % 24).padStart(2, '0'); return `<tr>${timRubrik(hh)}${cell(lista, kod, h, hh)}</tr>`; }).join('');
      return `<div class="dagblock dag-${kod}"><h3 class="dagrubrik" id="dr-${kod}">${dn}</h3><table class="hpl-tabell klassisk" aria-labelledby="dr-${kod}">`
        + `<caption class="sr-only">Avgångar från ${esc(hpl)} mot ${esc(mot)}, linje ${esc(d.linje)}, ${dn.toLowerCase()}, per timme.</caption><tbody>${rader}</tbody></table></div>`;
    }).join('');
    tabell = '<div class="klassisk-grid">${HPL_LISTA}'
      + `<div class="block dagblock-grid" role="region" tabindex="0" aria-label="Avgångar per timme">${block}</div></div>`;
  } else {
    const rader = timmar.map((h) => {
      const hh = String(h % 24).padStart(2, '0');
      return `<tr>${timRubrik(hh)}${grupper.map(([, lista, kod]) => cell(lista, kod, h, hh)).join('')}</tr>`;
    }).join('');
    const caption = `Avgångar från ${esc(hpl)} mot ${esc(mot)}, linje ${esc(d.linje)}, per timme och dagtyp.`;
    tabell = `<div class="block" role="region" tabindex="0" aria-labelledby="hpl-cap"><table class="hpl-tabell"><caption id="hpl-cap" class="sr-only">${caption}</caption>`
      + `<thead><tr><th scope="col" class="tim">Tim</th>${grupper.map(([dn]) => `<th scope="col">${dn}</th>`).join('')}</tr></thead><tbody>${rader}</tbody></table></div>`;
  }
  // Restid som tidslinje: medianen syns, spannet läses upp
  const minuter = (a, b) => (a === b ? `${a} minut${a !== 1 ? 'er' : ''}` : `${a} till ${b} minuter`);
  const foljande = d.hpl.map((h, k) => k).filter((k) => k > i && restider.has(k));
  let restidHtml = '';
  if (tabellstil() === 'klassisk') {
    // Linjens hållplatser i ordning med restiden hit (median, minuter) till vänster, den här markerad – som "Zon"-spalten
    // i de tryckta tabellerna. Ersätter restidslinjen.
    const sedda = new Set();
    const lista = d.hpl.map((h, k) => [h, k]).filter(([h]) => !sedda.has(h.namn) && sedda.add(h.namn)).map(([h, k]) => {
      const r = k > i && restider.get(k);
      const min = r ? Math.floor(median(r) + 0.5) : '';
      const tal = r ? SR(', ' + minuter(Math.min(...r), Math.max(...r))) : '';
      const namn = k === i ? `${esc(h.namn)}${SR(', här')}` : h.avg ? `<a href="${lankHpl(k)}">${esc(h.namn)}${tal}</a>` : `${esc(h.namn)}${tal}`;
      const cls = k === i ? 'har' : `${k < i ? 'fore' : ''}${h.rad ? '' : ' ejrad'}`.trim();
      return `<li${cls ? ` class="${cls}"` : ''}${k === i ? ' aria-current="location"' : ''}><span class="rmin" aria-hidden="true">${min}</span><span class="rnamn">${namn}</span></li>`;
    }).join('');
    // Utskrift: långa hållplatslistor kortas, först till hållplatserna härifrån, sedan till tabellhållplatserna.
    const unika = [...sedda];
    const iNamn = unika.indexOf(d.hpl[i].namn);
    const efter = d.hpl.filter((h, k) => k >= i).map((h) => h.namn).filter((n, k2, a) => a.indexOf(n) === k2);
    let listRader = unika.length, listLage = '';
    if (listRader > 46) { listLage = 'efter'; listRader = efter.length; }
    if (listRader > 46) { listLage = 'rader'; listRader = 1 + d.hpl.filter((h, k) => k > i && h.rad).length; }
    tryck = { lista: listLage };
    tabell = tabell.replace('${HPL_LISTA}', `<nav class="hpl-lista" aria-labelledby="hpl-lista-rubrik"><p class="hpl-lista-rubrik" id="hpl-lista-rubrik">`
      + `<span class="sr-only">Hållplatser på linje ${esc(d.linje)} med restid från ${esc(hpl)}</span><span aria-hidden="true">(Restid, minuter)</span></p><ol class="plain">${lista}</ol></nav>`);
  } else if (foljande.length) {
    const pkt = [`<li class="slut fet"><span class="namn">${esc(hpl)}</span>${SR(', här')}</li>`].concat(foljande.map((k, n) => {
      const r = restider.get(k), med = Math.floor(median(r) + 0.5), a = Math.min(...r), b = Math.max(...r);
      const inre = `${esc(d.hpl[k].namn)}${SR(', ' + minuter(a, b))}`;
      const namn = d.hpl[k].avg ? `<a class="namn" href="${lankHpl(k)}">${inre}</a>` : `<span class="namn">${inre}</span>`;
      return `<li${n === foljande.length - 1 ? ' class="slut"' : ''}>${namn}<span class="min" aria-hidden="true">${med}</span></li>`;
    }));
    restidHtml = `<section class="restid-sek" aria-labelledby="restid"><h2 id="restid">Restid från ${esc(hpl)}<span class="enhet" aria-hidden="true">, minuter (median)</span></h2>`
      + `<div class="diagram-scroll" role="region" aria-labelledby="restid"><ol class="linjediagram restid">${pkt.join('')}</ol></div></section>`;
  }
  const legend = `<li><a class="lbadge" href="${lankLinje}"><span class="sr-only">Linjetidtabell för linje </span>${esc(d.linje)}</a> mot ${esc(mot)}</li>`;
  const forkl = '<section aria-labelledby="forklaring"><h2 id="forklaring">Förklaring</h2><p>Tiderna avser tidigast möjliga avgångstid.</p>'
    + '<p>Varje rad är en timme och talen är minuter. En bokstav efter minuttalet hänvisar till Anmärkningar.</p></section>';
  return {
    tryck,
    titel: `Avgångar från ${hpl} mot ${mot} – ${mode.toLowerCase()} ${d.linje}`,
    html: huvud(d, d.hpl[i].plats ? `<a class="platslank" href="#plats=${esc(d.hpl[i].plats)}">${SR('Hållplats ')}${esc(hpl)}${SR(' – alla linjer och avgångar från platsen')}</a>` : `<span>${SR('Hållplats ')}${esc(hpl)}</span>`,
      `${mode}${linjetyp(d) ? ` · ${esc(linjetyp(d))}` : ''} · Avgångar mot ${esc(mot)}${SR(', linje ' + esc(d.linje))}`, farg,
      `<a class="nr" href="${lankLinje}"><span class="sr-only">Linjetidtabell för ${mode.toLowerCase()} linje </span>${esc(d.linje)}</a>`).replace('</h1></div>', `</h1><p class="undertitel" aria-hidden="true">Avgångar mot ${esc(mot)}</p></div>`)
      + `<main>${restidHtml}<div class="info"><section class="linjedest" aria-labelledby="linjedest"><h2 id="linjedest">Linjer och destinationer</h2><ul class="plain">${legend}</ul></section>`
      + `${forkl}${avvikande(d)}${anmarkningar(da, anvAnm)}</div><section id="tider" class="day${tabellstil() === 'klassisk' ? ' klassisk' : ''}" aria-labelledby="tider-rubrik">`
      + (tabellstil() === 'klassisk'
        ? `<div class="tider-huvud tunn"><h2 class="sr-only" id="tider-rubrik">Avgångar per timme</h2>${stilval()}</div>`
        : `<div class="tider-huvud"><h2 class="dayband" id="tider-rubrik">Avgångar per timme</h2>${stilval()}</div>`)
      + `${tabell}</section></main>` + fot(d),
  };
}

/* ---------------- Perioder ---------------- */
// Byts tiderna inne i perioden finns en tidtabell per period. Länkarna byter period; aktuell period markeras.
function periodval(d, href) {
  if (!d.perioder || d.perioder.length < 2) return '';
  const idag = new Date().toISOString().slice(0, 10);
  return `<nav class="perioder" aria-label="Tidtabellens giltighetsperiod"><p>Tidtabellen ändras under perioden. Välj period:</p><ul>`
    + d.perioder.map((x) => {
      const aktiv = x.fran === d.giltig.fran, nu = x.fran <= idag && idag <= x.till;
      return `<li><a href="${href(x)}"${aktiv ? ' aria-current="page"' : ''}>${giltighet(x)}${nu ? ' (gäller nu)' : ''}</a></li>`;
    }).join('') + '</ul></nav>';
}

// Linjenummer från realtid/störningar -> linjen i tidtabellerna (27S visas i linje 27:s tabell)
const tabellLinje = (l) => (linjePost(l) ? l : /S$/i.test(l) && linjePost(l.slice(0, -1)) ? l.slice(0, -1) : null);

/* ---------------- Alla linjer (startsidan) ---------------- */
// Linjebrickor i nummerordning (1, 2 … 10, 10X …). Tab går in i listan en gång, piltangenterna flyttar mellan brickorna.
const nrOrdning = (a, b) => (parseInt(a, 10) || 1e9) - (parseInt(b, 10) || 1e9) || a.localeCompare(b, 'sv');
// Startsidan: linjerna grupperade per trafikslag. Spårtrafik och båt syns direkt; bussarna (500+) ligger i hopfällda nummerserier.
const GRUPPER = [['Tunnelbana', (l) => l.trafikslag === 'Tunnelbana'], ['Pendeltåg', (l) => l.trafikslag === 'Pendeltåg'],
  ['Lokalbana och spårväg', (l) => l.trafikslag === 'Lokalbana' || l.trafikslag === 'Spårvagn'], ['Pendelbåt', (l) => l.trafikslag === 'Pendelbåt']];
function brickor(linjer, id) {
  return `<ul class="plain brickor" aria-describedby="alla-hjalp"${id ? ` id="${id}"` : ''}>${linjer.map((l, i) => `<li><a class="bricka" href="#linje=${encodeURIComponent(l.linje)}"`
    + ` style="${stil(l.linje, l.trafikslag, l.typ)}" tabindex="${i ? -1 : 0}">${SR(`${l.trafikslag} linje `)}${esc(l.linje)}</a></li>`).join('')}</ul>`;
}
function allaLinjer() {
  if (!index) return '';
  const linjer = [...index.linjer].sort((a, b) => nrOrdning(a.linje, b.linje));
  const grupp = (rubrik, ls) => (ls.length ? `<section class="linjegrupp"><h3>${rubrik}</h3>${brickor(ls)}</section>` : '');
  const bussar = linjer.filter((l) => l.trafikslag === 'Buss');
  const serier = new Map();
  for (const l of bussar) {
    const nr = parseInt(l.linje, 10);
    const k = l.typ === 'Närtrafiken' ? 'Närtrafiken' : l.typ === 'Ersättningsbuss' ? 'Ersättningsbussar'
      : !nr ? 'Övriga' : nr < 100 ? 'Linje 1–99' : `Linje ${Math.floor(nr / 100) * 100}–${Math.floor(nr / 100) * 100 + 99}`;
    if (!serier.has(k)) serier.set(k, []); serier.get(k).push(l);
  }
  const ordning = (k) => (k.startsWith('Linje') ? parseInt(k.slice(6), 10) : k === 'Närtrafiken' ? 1e4 : k === 'Ersättningsbussar' ? 1e4 + 1 : 1e4 + 2);
  const busshtml = [...serier.keys()].sort((a, b) => ordning(a) - ordning(b)).map((k) => {
    const ls = serier.get(k);
    return `<details class="bussserie"><summary><span>${k}</span><span class="antal">${ls.length} linjer</span></summary>${brickor(ls)}</details>`;
  }).join('');
  return `<section class="alla-linjer" aria-labelledby="alla-rubrik"><h2 id="alla-rubrik">Alla linjer</h2>`
    + '<p class="hjalp" id="alla-hjalp">Välj en linje för att se linjetidtabellen. Med tangentbordet: piltangenterna flyttar mellan linjerna i en grupp.</p>'
    + GRUPPER.map(([rubrik, f]) => grupp(rubrik, linjer.filter(f))).join('')
    + (bussar.length ? `<section class="linjegrupp"><h3>Buss <span class="antal">${bussar.length} linjer</span></h3><div class="bussserier">${busshtml}</div></section>` : '')
    + '</section>';
}
document.addEventListener('keydown', (e) => {
  const a = e.target.closest && e.target.closest('.brickor .bricka'); if (!a) return;
  const alla = [...a.closest('.brickor').querySelectorAll('.bricka')], i = alla.indexOf(a);
  // Antal brickor per rad räknas fram ur layouten, så att pil upp/ner går rakt upp/ner
  const perRad = alla.findIndex((x) => x.offsetTop !== alla[0].offsetTop);
  const steg = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: perRad > 0 ? perRad : 1, ArrowUp: perRad > 0 ? -perRad : -1 }[e.key];
  let j = steg !== undefined ? Math.min(alla.length - 1, Math.max(0, i + steg)) : e.key === 'Home' ? 0 : e.key === 'End' ? alla.length - 1 : -1;
  if (j < 0) return;
  e.preventDefault();
  a.tabIndex = -1; alla[j].tabIndex = 0; alla[j].focus();
});

/* ---------------- Utskrift på en sida ---------------- */
// Hållplatstabellen ska rymmas på en A4. Utskriftsreglerna (@media print) kopieras en gång till en stilmall där de gäller
// inuti .utskriftsprov; en kopia av sidan mäts där i sidans bredd (190 mm) och skalan sätts så att höjden ryms (273 mm).
let provStil = null;
function utskriftsprov() {
  if (provStil) return;
  const regler = [];
  for (const ss of document.styleSheets) {
    let rr; try { rr = ss.cssRules; } catch (e) { continue; }
    for (const rg of rr) {
      if (!(rg.media && [...rg.media].includes('print'))) continue;
      for (const x of rg.cssRules) if (x.selectorText) regler.push(`${x.selectorText.split(',').map((t) => `.utskriftsprov ${t.trim()}`).join(',')}{${x.style.cssText}}`);
    }
  }
  provStil = document.createElement('style'); provStil.textContent = regler.join('\n'); document.head.appendChild(provStil);
}
function anpassaUtskrift() {
  const blad = document.querySelector('#resultat .sheet.hplblad'); if (!blad) return;
  utskriftsprov();
  const box = document.createElement('div');
  box.className = 'utskriftsprov'; box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:absolute;left:-10000px;top:0;width:718px;visibility:hidden;pointer-events:none';
  const kopia = blad.cloneNode(true); kopia.style.setProperty('--tryckskala', '1'); kopia.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
  box.appendChild(kopia); document.body.appendChild(box);
  const h = kopia.getBoundingClientRect().height; box.remove();
  blad.style.setProperty('--tryckskala', Math.max(0.6, Math.min(1, 970 / h)).toFixed(3));
}
window.addEventListener('beforeprint', anpassaUtskrift);

/* ---------------- Hållplatstabellens utseende ---------------- */
// Klassisk (som SL:s tryckta stolptidtabeller, en tabell per dagtyp) eller kompakt (dagtyperna som kolumner). Valet sparas.
function tabellstil() { try { return localStorage.getItem('tabellstil') || 'klassisk'; } catch (e) { return 'klassisk'; } }
function stilval() {
  const s = tabellstil();
  return `<div class="stilval" role="group" aria-label="Tabellens utseende">${[['klassisk', 'Klassisk'], ['kompakt', 'Kompakt']]
    .map(([v, t]) => `<button type="button" data-stil="${v}" aria-pressed="${s === v}">${t}</button>`).join('')}</div>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.stilval [data-stil]'); if (!b) return;
  try { localStorage.setItem('tabellstil', b.dataset.stil); } catch (err) { /* sparas inte */ }
  visa().then(() => { const k = document.querySelector(`.stilval [data-stil="${b.dataset.stil}"]`); if (k) k.focus(); });
});

/* ---------------- Byt riktning ---------------- */
// Linjetabell -> andra riktningens linjetabell. Hållplatstabell -> samma hållplats (samma id, plats eller namn) i andra riktningen.
async function bytRiktning(p, rp, hpl) {
  const andra = p.riktningar.find((x) => x.r !== rp.r);
  if (!andra) return '';
  let hplId = '';
  if (hpl) {
    try {
      const d2 = await hamta(`data/linjer/${andra.fil}`);
      const kand = d2.hpl.filter((x) => x.avg);
      const m = kand.find((x) => x.id === hpl.id) || (hpl.plats && kand.find((x) => x.plats === hpl.plats)) || kand.find((x) => x.namn === hpl.namn);
      if (m) hplId = m.id;
    } catch (e) { /* då blir det linjetabellen */ }
  }
  const mal = hpl && !hplId ? ', linjetidtabellen' : '';
  return `<a class="bytrikt" href="${hashFor(p.linje, andra.r, hplId, '')}"><span aria-hidden="true">⇄</span> Byt riktning<span class="sr-only">: mot ${esc(andra.mot)}${mal}</span></a>`;
}

/* ---------------- Klockan nu ---------------- */
// Dagtyp för ett datum: lördag L, söndag och helgdag S, annars MF.
function pask(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
}
function dagtypFor(dt) {
  const y = dt.getFullYear(), md = `${dt.getMonth() + 1}-${dt.getDate()}`;
  const p = pask(y), dag = (n) => { const x = new Date(p); x.setDate(x.getDate() + n); return `${x.getMonth() + 1}-${x.getDate()}`; };
  const helg = ['1-1', '1-6', '5-1', '6-6', '12-25', '12-26', dag(-2), dag(0), dag(1), dag(39), dag(49)];
  if (helg.includes(md) || dt.getDay() === 0) return 'S';
  return dt.getDay() === 6 ? 'L' : 'MF';
}
// Markerar nästa avgång (hållplatstabell) eller nästa tur (linjetabell) för dagens dagtyp. Körs om varje halvminut.
function markeraNu() {
  const root = $('resultat');
  root.querySelectorAll('.nu-nasta,.nu-rad,.nu-kol').forEach((el) => el.classList.remove('nu-nasta', 'nu-rad', 'nu-kol'));
  root.querySelectorAll('.nu-sr').forEach((el) => { el.textContent = ''; });
  const nu = new Date(), sek = nu.getHours() * 3600 + nu.getMinutes() * 60;
  const igar = new Date(nu); igar.setDate(igar.getDate() - 1);
  const imorgon = new Date(nu); imorgon.setDate(imorgon.getDate() + 1);
  // Trafikdygn: nattrafik efter midnatt hör till gårdagen. Nattlinjer: natten mot i dag, annars natten mot i morgon.
  const natt = !!root.querySelector('.sheet[data-natt]');
  const kand = natt ? [[dagtypFor(nu), sek + 86400], [dagtypFor(imorgon), sek]] : [[dagtypFor(igar), sek + 86400], [dagtypFor(nu), sek]];
  const klocka = nu.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
  for (const [dag, t] of kand) {
    const avg = [...root.querySelectorAll(`.hpl-tabell td[data-dag="${dag}"] .avg`)].find((a) => Number(a.dataset.t) >= t);
    if (avg) {
      avg.classList.add('nu-nasta'); avg.closest('tr').classList.add('nu-rad');
      avg.querySelector('.nu-sr').textContent = `Nästa avgång, klockan är nu ${klocka}: `;
      return;
    }
    const th = [...root.querySelectorAll(`table[data-dag="${dag}"] thead th[data-t]`)].find((x) => Number(x.dataset.t) >= t);
    if (th) {
      const n = th.cellIndex, tabell = th.closest('table');
      tabell.querySelectorAll('tr').forEach((tr) => tr.cells[n] && tr.cells[n].classList.add('nu-kol'));
      th.querySelector('.nu-sr').textContent = `Nästa tur, klockan är nu ${klocka}. `;
      return;
    }
  }
}
setInterval(() => { if (document.visibilityState === 'visible') markeraNu(); }, 30000);

document.addEventListener('click', (e) => { if (e.target.closest('.skrivut')) window.print(); });

/* ---------------- Anmärkningar av/på ---------------- */
// Avmarkerade anmärkningar tonar ned turerna. Hållplatstabellens avgångar tas bort ur uppläsningen,
// linjetabellens turer får "avmarkerad" i kolumnrubriken.
document.addEventListener('change', (e) => {
  if (!e.target.matches('[data-anmval]')) return;
  const av = [...document.querySelectorAll('[data-anmval]')].filter((x) => !x.checked).map((x) => x.dataset.anmval);
  document.querySelectorAll('#resultat [data-anm]').forEach((el) => {
    const dold = [...el.dataset.anm].some((k) => av.includes(k));
    el.classList.toggle('avmarkerad', dold);
    if (el.classList.contains('avg')) { if (dold) el.setAttribute('aria-hidden', 'true'); else el.removeAttribute('aria-hidden'); }
    const sr = el.querySelector(':scope > .avm-sr'); if (sr) sr.textContent = dold ? ' Avmarkerad.' : '';
  });
  status(av.length ? `Turer med anmärkning ${av.join(', ')} är nedtonade.` : 'Alla turer visas.');
});

/* ---------------- Gränssnitt ---------------- */
// Linjediagram som är bredare än fönstret går att skrolla i sidled; då får de tabbstopp så att tangentbordet når dem.
function skrollbara() {
  document.querySelectorAll('.diagram-scroll').forEach((el) => {
    if (el.scrollWidth > el.clientWidth + 1) el.setAttribute('tabindex', '0'); else el.removeAttribute('tabindex');
  });
}
window.addEventListener('resize', () => { clearTimeout(skrollbara.t); skrollbara.t = setTimeout(skrollbara, 200); });
let index = null;
const lasHash = () => Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
const hashFor = (linje, r, hplId, period) => '#' + new URLSearchParams(Object.assign({ linje, riktning: r }, hplId ? { hallplats: hplId } : {}, period ? { period } : {})).toString();
const linjePost = (l) => index.linjer.find((x) => x.linje === l);
const riktningsPost = (p, r) => p.riktningar.find((x) => x.r === r) || p.riktningar[0];
const status = (t) => { $('status').textContent = t; };

async function fyllRiktning(linje, valdR) {
  const p = linjePost(linje), box = $('riktning');
  $('riktning-falt').hidden = !p; $('hpl-falt').hidden = !p;
  if (!p) return;
  const r = riktningsPost(p, valdR).r;
  box.innerHTML = p.riktningar.map((x) => `<label><input type="radio" name="riktning" value="${x.r}"${x.r === r ? ' checked' : ''}> Mot ${esc(x.mot)}</label>`).join('');
  await fyllHpl(p, r);
}
async function fyllHpl(p, r, valdId) {
  const d = await hamta(`data/linjer/${riktningsPost(p, r).fil}`);
  $('hpl').innerHTML = '<option value="">Hela linjen (linjetidtabell)</option>'
    + d.hpl.map((h, i) => (h.avg ? `<option value="${h.id}">Avgångar från ${esc(h.namn)}</option>` : '')).join('');
  if (valdId) $('hpl').value = valdId;
  status(`Linje ${p.linje} mot ${riktningsPost(p, r).mot}: ${d.hpl.length} hållplatser.`);
}

async function visa() {
  const h = lasHash(), ut = $('resultat');
  if (h.plats) return visaPlats(h.plats);
  document.body.classList.toggle('start', !location.hash);
  if (!location.hash) { ut.innerHTML = allaLinjer(); document.title = 'Tidtabeller – SL (prototyp)'; return; }
  if (!h.linje || !index) return;   // t.ex. #resultat från hopplänken: behåll det som visas
  const p = linjePost(h.linje);
  if (!p) { felRuta(`Hittar ingen linje ${h.linje}.`); return; }
  const rp = riktningsPost(p, h.riktning);
  $('linje').value = p.linje;
  await fyllRiktning(p.linje, rp.r);
  status('Hämtar tidtabellen …');
  try {
    let d = await hamta(`data/linjer/${rp.fil}`);
    // Flera perioder (t.ex. nya tider från 25 mars): välj den som står i adressen, annars den förvalda
    const per = (d.perioder || []).find((x) => x.fran === h.period);
    if (per && per.fil !== rp.fil) d = await hamta(`data/linjer/${per.fil}`);
    let i = h.hallplats ? d.hpl.findIndex((x) => x.id === h.hallplats && x.avg) : -1;
    $('hpl').value = i >= 0 ? h.hallplats : '';
    const period = d.perioder && d.perioder.length > 1 ? d.giltig.fran : '';
    const lank = (k) => hashFor(p.linje, rp.r, d.hpl[k].id, period);
    const res = i >= 0 ? hallplatstabell(d, i, lank, hashFor(p.linje, rp.r, '', period)) : linjetabell(d, lank);
    const byt = await bytRiktning(p, rp, i >= 0 ? d.hpl[i] : null);
    ut.innerHTML = periodval(d, (x) => hashFor(p.linje, rp.r, i >= 0 ? d.hpl[i].id : '', x.fran)) + res.html.replace('</header>', `</header><div class="bytrad">${byt}<button type="button" class="skrivut"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M7 3h10v4H7zM5 8h14a2 2 0 0 1 2 2v6h-3v5H6v-5H3v-6a2 2 0 0 1 2-2zm3 7v4h8v-4zm9-5a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"/></svg> Skriv ut</button></div>`);
    const blad = ut.querySelector('.sheet'); blad.classList.add(res.linje ? 'linjeblad' : 'hplblad');
    if (d.natt) blad.dataset.natt = '';
    if (res.tryck && res.tryck.lista) blad.dataset.tryckLista = res.tryck.lista;
    if (res.tryck) anpassaUtskrift();
    if (d.hanvisning) (blad.querySelector('.bytrad') || blad.querySelector('header')).insertAdjacentHTML('afterend', `<p class="hanvisning" role="note">${esc(d.hanvisning)}</p>`);
    if (d.bestallning) (blad.querySelector('.hanvisning') || blad.querySelector('.bytrad') || blad.querySelector('header')).insertAdjacentHTML('afterend',
      `<p class="hanvisning" role="note"><b>Beställningstrafik.</b> ${esc(d.bestallning)} Tiderna i tabellen är ungefärliga – den exakta tiden får du när du bokar.</p>`);
    markeraNu();
    document.title = `${res.titel} (prototyp)`;
    status(i >= 0 ? `Visar avgångar från ${d.hpl[i].namn}, linje ${p.linje}.` : `Visar linjetidtabell för linje ${p.linje} mot ${rp.mot}.`);
    skrollbara();
    const h1 = ut.querySelector('h1'); if (h1) h1.focus();
  } catch (e) {
    felRuta(`Kunde inte hämta tidtabellen (${e.message}).`);
  }
}

async function start() {
  try { index = await hamta('data/linjer.json'); } catch (e) { felRuta('Kunde inte hämta linjelistan.'); startaSok(); window.addEventListener('hashchange', visa); visa(); return; }
  const grupper = {};
  index.linjer.forEach((l) => { (grupper[l.trafikslag] = grupper[l.trafikslag] || []).push(l); });
  $('linje').innerHTML = '<option value="">Välj linje</option>' + Object.entries(grupper).map(([m, ls]) => `<optgroup label="${esc(m)}">`
    + ls.map((l) => `<option value="${esc(l.linje)}">${esc(l.linje)}${typAv(l.typ) && typAv(l.typ).toLowerCase() !== m.toLowerCase() ? ' – ' + esc(typAv(l.typ)) : ''}</option>`).join('') + '</optgroup>').join('');
  $('version').textContent = `Data från SL:s GTFS-flöde, version ${index.version}, bearbetad ${index.skapad}. Tidtabellerna räknas fram i webbläsaren.`;
  $('linje').addEventListener('change', () => fyllRiktning($('linje').value));
  $('riktning').addEventListener('change', (e) => fyllHpl(linjePost($('linje').value), e.target.value));
  $('valj').addEventListener('submit', (e) => {
    e.preventDefault();
    const l = $('linje').value; if (!l) { status('Välj en linje först.'); $('linje').focus(); return; }
    const r = (document.querySelector('input[name=riktning]:checked') || {}).value;
    const nu = lasHash();   // behåll vald period om linje och riktning är desamma
    const ny = hashFor(l, r, $('hpl').value, nu.linje === l && nu.riktning === r ? nu.period : '');
    if (ny === location.hash) visa(); else location.hash = ny;
  });
  window.addEventListener('hashchange', visa);
  startaSok();
  visa();
}
document.addEventListener('DOMContentLoaded', start);
