'use strict';
/* Prototyp: linjetidtabell och hållplatstidtabell räknas fram i webbläsaren från data/linjer/<linje>_<riktning>.json.
   Markup och CSS är desamma som i tidtabell_v8.py (WCAG-granskade). */

const FARG = { Buss: '#d71d24', 'Pendelbåt': '#0077b3', Tunnelbana: '#0073aa', 'Pendeltåg': '#c2185b', 'Spårvagn': '#6a6d66', Lokalbana: '#7b4a91' };
const MAN = ['', 'januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];
const DAGTYP = [['MF', 'Måndag–fredag'], ['L', 'Lördag'], ['S', 'Söndag och helgdag']];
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
function linjetyp(d) {
  const t = (d.typ || '').trim();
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
  return `<div class="sheet" style="--mode:${farg}"><header><div class="top"><span class="ikon" aria-hidden="true">${ikonFor(d.trafikslag)}</span>`
    + `${fore}<h1 tabindex="-1">${h1}</h1></div><p class="mode">${band}</p></header>`;
}
function fot(d) { return `<footer><p>Giltig ${giltighet(d.giltig)}</p><p>Linje ${esc(d.linje)}</p></footer></div>`; }
function avvikande(d) {
  return d.allmant.length ? `<section aria-labelledby="avvikande"><h2 id="avvikande">Avvikande trafik</h2>${d.allmant.map((x) => `<p>${esc(x)}</p>`).join('')}</section>` : '';
}
function anmarkningar(d, nycklar) {
  const k = [...nycklar].sort();
  return k.length ? `<section aria-labelledby="anmarkningar"><h2 id="anmarkningar">Anmärkningar</h2>${k.map((x) => `<p><b>${x}</b>&nbsp;&nbsp;${esc(d.anm[x])}</p>`).join('')}</section>` : '';
}

/* ---------------- Linjetidtabell ---------------- */
function linjetabell(d, lankHpl) {
  const mode = d.trafikslag, farg = FARG[mode] || FARG.Buss;
  const namn = (i) => d.hpl[i].namn;
  const rader = d.hpl.map((h, i) => ({ ...h, i })).filter((h) => h.rad);
  const radnamn = new Set(rader.map((r) => r.namn));
  const rubrik = `${namn(0)}–${d.mot}`;
  const antal = {};
  const etikett = rader.map((r, ri) => {
    antal[r.namn] = (antal[r.namn] || 0) + 1;
    let extra = antal[r.namn] > 1 ? ` (${ORDTAL[antal[r.namn]] || antal[r.namn] + ':e'} gången)` : '';
    if (ri === rader.length - 1) extra += ', ankomst';
    return esc(r.namn) + (extra ? SR(extra) : '');
  });
  const turRubrik = (t) => {
    const f = t.c[0], l = t.c[t.c.length - 1];
    return `Avgång ${hhmm(tidVid(f))} från ${esc(namn(f[0]))}, ankomst till ${esc(namn(l[0]))} ${hhmm(l[1] != null ? l[1] : tidVid(l))}`
      + (t.a || []).map((k) => `. Anmärkning ${k}: ${anmText(d, k)}`).join('');
  };
  const anvAnm = new Set();
  const sektioner = [];
  DAGTYP.forEach(([kod, dn], di) => {
    const turer = d.turer.filter((t) => t.d.includes(kod))
      .sort((a, b) => tidVid(a.c[0]) - tidVid(b.c[0]) || a.c[0][0] - b.c[0][0]);
    if (!turer.length) return;
    const nblock = Math.ceil(turer.length / 20), block = [];
    for (let k = 0, bi = 1; k < turer.length; k += 20, bi++) {
      const js = turer.slice(k, k + 20);
      const trs = rader.map((r, ri) => {
        const celler = js.map((t) => {
          const c = t.c.find((x) => x[0] === r.i);
          if (c) return `<td>${hhmm(tidVid(c))}</td>`;
          const forsta = t.c[0][0], sista = t.c[t.c.length - 1][0];
          return r.i < forsta || r.i > sista ? `<td>${SR('Går inte hit')}</td>`
            : `<td class="dash"><span aria-hidden="true">—</span>${SR('Stannar inte')}</td>`;
        }).join('');
        return `<tr><th scope="row">${etikett[ri]}</th>${celler}</tr>`;
      });
      if (js.some((t) => t.a)) {
        js.forEach((t) => (t.a || []).forEach((k) => anvAnm.add(k)));
        trs.unshift(`<tr class="anm"><th scope="row">Anmärkning</th>${js.map((t) => (t.a ? `<td>${t.a.join('')}</td>` : `<td>${SR('Ingen')}</td>`)).join('')}</tr>`);
      }
      const cid = `dag${di + 1}-b${bi}`;
      const cap = `${mode} linje ${esc(d.linje)} ${esc(rubrik)}. ${dn}: turer som startar ${hhmm(tidVid(js[0].c[0]))} till och med ${hhmm(tidVid(js[js.length - 1].c[0]))}.${nblock > 1 ? ` Del ${bi} av ${nblock}.` : ''}`;
      block.push(`<div class="block" role="region" tabindex="0" aria-labelledby="${cid}"><table><caption id="${cid}" class="sr-only">${cap}</caption>`
        + `<thead><tr><th>${SR('Hållplats')}</th>${js.map((t) => `<th>${SR(turRubrik(t))}</th>`).join('')}</tr></thead><tbody>${trs.join('')}</tbody></table></div>`);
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
    const ikoner = b.length ? `<span class="byte" aria-hidden="true">${b.map((x) => `<i>${x}</i>`).join('')}</span>` : '';
    const inre = `${esc(n)}${extra.length ? SR(', ' + extra.join(', ')) : ''}`;
    // Namnet länkar till hållplatstabellen (inte sista hållplatsen, där ingen kan stiga på)
    const namn = n in hplIndex ? `<a class="namn" href="${lankHpl(hplIndex[n])}">${inre}</a>` : `<span class="namn">${inre}</span>`;
    return `<li class="${cs.join(' ')}">${namn}${ikoner}</li>`;
  }).join('');
  const forkl = `<section aria-labelledby="forklaring"><h2 id="forklaring">Förklaring</h2>`
    + (d.allaRader ? '' : `<p>Alla hållplatser för linje ${esc(d.linje)} mot ${esc(d.mot)} finns ovan. Hållplatsnamn i fet stil förekommer i tidtabellen nedan.</p>`)
    + `<p>Tiderna avser tidigast möjliga avgångstid.</p><p><span aria-hidden="true">—&nbsp;&nbsp;Stannar inte</span>${SR('Ett streck i tabellen betyder att turen inte stannar vid hållplatsen.')}</p>`
    + ['T', 'J', 'L'].filter((x) => allaByten.has(x)).map((x) => `<p class="bytesrad"><span class="byte" aria-hidden="true"><i>${x}</i></span>Byte till ${BYTE[x]}</p>`).join('')
    + '</section>';
  return {
    titel: `Tidtabell för ${mode.toLowerCase()} linje ${d.linje}: ${rubrik}`,
    html: huvud(d, `<span class="nr"><span class="sr-only">${mode} linje </span>${esc(d.linje)}</span><span>&nbsp;${esc(rubrik)}</span>`, mode + (linjetyp(d) ? ` · ${esc(linjetyp(d))}` : ''), farg)
      + `<main><div class="overdel${diagram.length <= 14 ? ' kort' : ''}"><section aria-labelledby="strackning"><h2 id="strackning" class="sr-only">Linjens hållplatser i ordning. Välj en hållplats för att se avgångarna därifrån.</h2><div class="diagram-scroll" role="region" aria-labelledby="strackning"><ol class="linjediagram${diagram.length > 34 ? ' manga' : ''}">${li}</ol></div></section>`
      + `<div class="info">${forkl}${avvikande(d)}${anmarkningar(d, anvAnm)}</div></div><div id="tider">${sektioner.join('')}</div></main>` + fot(d),
  };
}

/* ---------------- Hållplatstidtabell ---------------- */
function hallplatstabell(d, i, lankHpl, lankLinje) {
  const mode = d.trafikslag, farg = FARG[mode] || FARG.Buss, hpl = d.hpl[i].namn;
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
  const grupper = DAGTYP.map(([kod, dn]) => [dn, avg.filter((a) => a.d.includes(kod)).sort((a, b) => a.t - b.t)]).filter(([, v]) => v.length);
  if (!grupper.length) return { titel: hpl, html: `<p class="status">Inga avgångar från ${esc(hpl)} med linje ${esc(d.linje)}.</p>` };
  const timmar = [...new Set(avg.map((a) => Math.floor(a.t / 3600)))].sort((a, b) => a - b);
  const rader = timmar.map((h) => {
    const hh = String(h % 24).padStart(2, '0');
    const celler = grupper.map(([, lista]) => {
      const deps = lista.filter((a) => Math.floor(a.t / 3600) === h);
      if (!deps.length) return `<td>${SR('Inga avgångar')}</td>`;
      return '<td>' + deps.map((a) => {
        const mm = String(Math.floor(a.t / 60) % 60).padStart(2, '0');
        const syn = `<span class="m">${mm}</span>` + (a.k.length ? `<sup>${a.k.join('')}</sup>` : '');
        const tal = `${hh}:${mm}` + a.k.map((k) => `, anmärkning ${k}: ${anmText(da, k)}`).join('') + '.';
        return `<span class="avg"><span aria-hidden="true">${syn}</span>${SR(tal)}</span>`;
      }).join(' ') + '</td>';
    }).join('');
    return `<tr><th scope="row"><span aria-hidden="true">${hh}</span>${SR('Klockan ' + hh)}</th>${celler}</tr>`;
  }).join('');
  const caption = `Avgångar från ${esc(hpl)} mot ${esc(mot)}, linje ${esc(d.linje)}, per timme och dagtyp.`;
  const tabell = `<div class="block" role="region" tabindex="0" aria-labelledby="hpl-cap"><table class="hpl-tabell"><caption id="hpl-cap" class="sr-only">${caption}</caption>`
    + `<thead><tr><th scope="col" class="tim">Tim</th>${grupper.map(([dn]) => `<th scope="col">${dn}</th>`).join('')}</tr></thead><tbody>${rader}</tbody></table></div>`;
  // Restid som tidslinje: medianen syns, spannet läses upp
  const minuter = (a, b) => (a === b ? `${a} minut${a !== 1 ? 'er' : ''}` : `${a} till ${b} minuter`);
  const foljande = d.hpl.map((h, k) => k).filter((k) => k > i && restider.has(k));
  let restidHtml = '';
  if (foljande.length) {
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
    titel: `Avgångar från ${hpl} mot ${mot} – ${mode.toLowerCase()} ${d.linje}`,
    html: huvud(d, `<span>${SR('Hållplats ')}${esc(hpl)}</span>`,
      `${mode}${linjetyp(d) ? ` · ${esc(linjetyp(d))}` : ''} · Avgångar mot ${esc(mot)}${SR(', linje ' + esc(d.linje))}`, farg,
      `<a class="nr" href="${lankLinje}"><span class="sr-only">Linjetidtabell för ${mode.toLowerCase()} linje </span>${esc(d.linje)}</a>`)
      + `<main>${restidHtml}<div class="info">${d.hpl[i].plats ? `<section aria-labelledby="platsen"><h2 id="platsen">Platsen</h2><p><a href="#plats=${esc(d.hpl[i].plats)}">Alla linjer och avgångar från ${esc(hpl)}</a></p></section>` : ''}<section aria-labelledby="linjedest"><h2 id="linjedest">Linjer och destinationer</h2><ul class="plain">${legend}</ul></section>`
      + `${forkl}${avvikande(d)}${anmarkningar(da, anvAnm)}</div><section id="tider" class="day" aria-labelledby="tider-rubrik"><h2 class="dayband" id="tider-rubrik">Avgångar per timme</h2>${tabell}</section></main>` + fot(d),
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
  if (!location.hash) { ut.innerHTML = ''; document.title = 'Tidtabeller – SL (prototyp)'; return; }
  if (!h.linje || !index) return;   // t.ex. #resultat från hopplänken: behåll det som visas
  const p = linjePost(h.linje);
  if (!p) { status(`Hittar ingen linje ${h.linje}.`); return; }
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
    ut.innerHTML = periodval(d, (x) => hashFor(p.linje, rp.r, i >= 0 ? d.hpl[i].id : '', x.fran)) + res.html;
    document.title = `${res.titel} (prototyp)`;
    status(i >= 0 ? `Visar avgångar från ${d.hpl[i].namn}, linje ${p.linje}.` : `Visar linjetidtabell för linje ${p.linje} mot ${rp.mot}.`);
    skrollbara();
    const h1 = ut.querySelector('h1'); if (h1) h1.focus();
  } catch (e) {
    status(`Kunde inte hämta tidtabellen (${e.message}).`);
  }
}

async function start() {
  try { index = await hamta('data/linjer.json'); } catch (e) { status('Kunde inte hämta linjelistan.'); startaSok(); window.addEventListener('hashchange', visa); visa(); return; }
  const grupper = {};
  index.linjer.forEach((l) => { (grupper[l.trafikslag] = grupper[l.trafikslag] || []).push(l); });
  $('linje').innerHTML = '<option value="">Välj linje</option>' + Object.entries(grupper).map(([m, ls]) => `<optgroup label="${esc(m)}">`
    + ls.map((l) => `<option value="${esc(l.linje)}">${esc(l.linje)}${l.typ && l.typ.toLowerCase() !== m.toLowerCase() ? ' – ' + esc(l.typ) : ''}</option>`).join('') + '</optgroup>').join('');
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
