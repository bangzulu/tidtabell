# Tidtabell – prototyp

Välj en SL-linje och se **linjetidtabellen**, eller välj en hållplats och se **hållplatstidtabellen** (stolptidtabellen) för den linjen. Inga tidtabeller genereras i förväg: varje tabell räknas fram i webbläsaren när den efterfrågas.

## Så fungerar det

```
navets datarelease (gtfs.zip, ~50 MB, sl_sites.json, places.json)
   │  varje natt, GitHub Actions (.github/workflows/bygg.yml)
   ▼
bygg/gtfs_data.py  →  site/data/linjer.json            (lista över linjer och riktningar)
                   →  site/data/sok.json               (sökindex: platser + linjer med alias)
                   →  site/data/platser/<id>.json      (platssidan: linjer, hållplatslägen, närliggande platser)
                      site/data/linjer/<linje>_<r>.json (en fil per linje och riktning, 5–150 kB)
   │  Fly.io (tidtabell.fly.dev, Caddy, skalar till noll)
   ▼
site/index.html + app.js  →  linjetabell eller hållplatstabell, byggd i webbläsaren
```

- **Det tunga görs en gång per natt:** läsa GTFS, slå ihop turer, räkna fram dagtyper (måndag–fredag, lördag, söndag och helgdag), anmärkningar ("Går inte 22 december–5 januari"), giltighet och hållplatsordning. Logiken finns i `bygg/gtfs_till_toi.py`.
- **Det lätta görs per förfrågan:** `site/app.js` hämtar en linjes JSON och bygger tabellen. Markup och CSS (`site/tidtabell.css`) är desamma som i de WCAG-granskade HTML-tidtabellerna: tabeller med rubriker, dolda texter för skärmläsare, utskrift i A4 liggande.
- **Länkar går att dela:** `#linje=74&riktning=1` (linjetabell) och `#linje=74&riktning=1&hallplats=<id>` (hållplatstabell).

## Köra lokalt

```
curl -o sl.zip "https://opendata.samtrafiken.se/gtfs/sl/sl.zip?key=DIN_NYCKEL"
python3 bygg/gtfs_data.py sl.zip site/data      # ca 30 s, bara standardbiblioteket
cd site && python3 -m http.server 8000          # öppna http://localhost:8000
```

`bygg/gtfs_till_toi.py` kan också skriva XML i samma format som SL:s TOI-export (för `tidtabell_v8.py`).

## Publicering

Sajten körs på **https://tidtabell.fly.dev** (Fly-appen `tidtabell`: Caddy som serverar `site/`, se `fly.toml` och `fly/`). `bygg.yml` driftsätter varje natt och vid push, och kräver repo-hemligheten `FLY_API_TOKEN`. Den gamla adressen på GitHub Pages vidarekopplar till Fly (`vidarekoppling/`); saknas token eller misslyckas Fly publiceras hela sajten på Pages som reserv. GTFS, SL:s siter och stoppunkter samt platsuppslagets platser hämtas från navets datarelease ([bangzulu/navet](https://github.com/bangzulu/navet)), så ingen Trafiklab-nyckel behövs.

## Begränsningar (prototyp)

- Fritextanmärkningar från trafikplaneringen finns inte i GTFS.
- Hållplatstabellen visar en linje i taget och slår ihop hållplatslägen till hållplats.
- Kräver JavaScript. I produktion bör en förrenderad version finnas som grund.

## Platssidan och sök

- En plats är en SL-site (Transport-API `/v1/sites?expand=true`, hämtas av navet och laddas ner i bygget som `sl_siter.json` och `sl_stoppunkter.json`). Överlappande siter slås ihop: varje stopområde får en ägare, stationssiten (id 9000–9999) med flest stopområden, annars den minsta siten. Övriga siters namn blir sökord. Stopområden utan site grupperas som i [bangzulu/typeahead](https://github.com/bangzulu/typeahead), som också ger kommun och vikt till sökindexet.
- Sökmotorn är typeahead-repots `web/search.js`, kopierad till `site/sok.js` (aliaslistan till `site/sok-alias.json`). Linjer matchas på nummer och på alias från GTFS (`route_long_name`/`route_desc`: Saltsjöbanan, Röda linjen, blåbuss …).
- Nattlinjer (minst 80 % av turerna startar 22–05) redovisas per natt: "Natt mot måndag–fredag" osv. Linjer som inte går att visa rättvisande ur GTFS får en hänvisning i `bygg/hanvisning.json` (linje -> text).
- Realtidsavgångar (SL Transport-API) och störningar (SL Deviations-API) hämtas i webbläsaren med platsens SL-site-id.
- Kartan är Leaflet med OpenStreetMap-kartbilder. Service tas ur OpenStreetMap (Geofabriks Sverige-fil, filtrerad med osmium) en gång i veckan i bygget (`bygg/service.py`), eftersom SL inte publicerar serviceutbud som öppen data. Kommandona står i workflowfilen.
