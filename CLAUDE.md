# tidtabell: linje- och hållplatstidtabeller från GTFS

- Välj en linje för linjetidtabell eller en hållplats för hållplatstidtabell. Byggs på SL:s öppna GTFS-data (ingen XML).
- Så fungerar det i koden: `bygg.yml` hämtar varje natt GTFS, siter och stoppunkter från navets datarelease, gör om till en JSON-fil per linje och riktning (`bygg/`) och driftsätter `site/` på Fly (`tidtabell.fly.dev`, Caddy, `fly.toml`). GitHub Pages visar bara en vidarekoppling (`vidarekoppling/`). Utseendet (sidhuvud, sök, startsida) kommer från navets gemensamma SL-stil (`navet-api.fly.dev/ui/v1/sl-stil.css`, reservkopia i `site/ui/` vid bygget); själva tidtabellsbladen har eget tryckt utseende i `tidtabell.css`. Själva tabellen ritas i webbläsaren när man väljer linje eller hållplats.
- Tabellerna ska följa WCAG: väl uppmärkta tabeller och aria, så att de fungerar med skärmläsare och talsyntes.
- Platssidan: gruppera platser enligt SL:s sites (t.ex. Slussen, Södra station och Odenplan är var sin plats).
- Att göra: filtrera realtidsavgångar på linje, riktning och läge; pausknapp för avgångar som uppdateras automatiskt (WCAG 2.2.2).
- Senare: filter i linjelistan, beräknad "I närheten".
- Ingen egen Trafiklab-nyckel behövs (data kommer från navet).
- Relaterat: ett tidigare spår gjorde om SL:s tidtabells-XML till HTML i samma stil som SL:s PDF-tidtabeller (testat med linje 80, pendelbåt, och linje 1, buss).
