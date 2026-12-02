# colleo-website

Website van Colleo BV (colleo.be). Elke push naar `main` wordt automatisch gepubliceerd via Cloudflare Pages (project "colleo").

## Wachtwoordscherm

Sinds 2 december 2026 is de publieke site open: het algemene wachtwoordscherm is weg (laatste regels van `gate()` in `functions/_middleware.js`; daar staat ook hoe je het terugzet).

- **`functions/_middleware.js` niet verwijderen**: het beschermt nog altijd het cursistenportaal (`/portaal`, `/profiel`, `/les`, `/wachtwoord`) en de e-learnings (enkel met toegang).
- `SITE_PASSWORD` blijft nuttig voor het team: wie ermee inlogt (via een e-learning- of portaalpagina), ziet het portaal en de e-learnings als voorbeeldweergave.
- E-learning Complexe pijn (`/elearning-pijn`): het gedeelde `ELEARNING_PASSWORD` blijft werken voor de groep van 2026.
- Uitloggen: `/__logout`. Netlify wordt niet meer gebruikt.

## Menu

Het menu bovenaan en de links in de footer staan op één plek: `menu.js` (lijsten `MENU` en `FOOTER`). Elke pagina heeft een lege `<div class="nav-links"></div>` en `<div class="footer-links"></div>` en laadt `<script src="/menu.js"></script>`. De menuknop op gsm zit ook in dat script.

## Delen en zoekmachines

Elke publieke pagina heeft een beschrijving en deelinfo (`og:`-tags) met de deelafbeelding `img/deel.jpg` (1200 × 630). Daarnaast `robots.txt` (portaal, beheer en statistieken uitgesloten) en `sitemap.xml`.

## Statistieken (cookievrij)

Eigen bezoekersstatistieken, zonder cookies of externe diensten. Dashboard: **colleo.be/statistieken** (eigen wachtwoord, los van het wachtwoordscherm).

- `s.js` — meetscript, staat onderaan elke pagina. Meet paginaweergaven, actieve tijd, scrolldiepte, herkomst en in de e-learnings elk scherm apart (+ toetsresultaat, gestarte video's, feedback).
- `functions/api/s.js` — slaat de metingen op. Geen IP-adressen; unieke bezoekers via een hash die elke dag verandert. Bots worden gefilterd. Data ouder dan ± 25 maanden wordt automatisch gewist.
- `functions/api/stats.js` + `statistieken.html` — het dashboard.

**Eenmalig instellen in Cloudflare:**
1. Storage & databases → D1 → Create database `colleo-stats`.
2. Workers & Pages → colleo → Settings → Bindings → Add → D1 database: variabele `STATS_DB` → `colleo-stats`.
3. Settings → Variables and Secrets → `STATS_PASSWORD` (Secret) = wachtwoord voor het dashboard.
4. Opnieuw deployen. De tabellen worden automatisch aangemaakt.

Tips:
- Campagnes meten: voeg `?bron=…` toe aan links, bv. `colleo.be?bron=nieuwsbrief` of `?bron=qr` op de QR-code.
- Eigen bezoeken uitsluiten: vink onderaan het dashboard "Mijn bezoeken niet meetellen" aan (per toestel/browser).
- Eigen gebeurtenis meten vanuit een pagina: `colleoTrack('naam', 'label', getal)`.

## Inschrijvingen en beheerportaal

- Het inschrijfformulier op de homepagina stuurt naar `functions/api/inschrijving.js`, dat alles bewaart in de D1-database van de statistieken (`STATS_DB`, tabel `inschrijving`, wordt automatisch aangemaakt). Velden: voornaam, achternaam, e-mail, RIZIV, gsm, factuur op eigen naam of onderneming (naam + ondernemingsnummer met controle), adres.
- **Beheer: colleo.be/beheer.** Log in via colleo.be/login met `info@colleo.be` en het beheerwachtwoord. Overzicht van alle inschrijvingen, status (nog niet betaald / betaald / geannuleerd), notities en export naar CSV.
- **Eenmalig instellen in Cloudflare:** Settings → Variables and Secrets → `ADMIN_PASSWORD` (Secret) = beheerwachtwoord. Nooit in de code zetten: deze repository is openbaar. Optioneel `ADMIN_EMAIL` als het beheeradres ooit wijzigt.
- Code: `functions/api/_app.js` (database, login, controles), `login.js`, `logout.js`, `beheer.js`, `beheer.html`.

- De prijs wordt op de server bepaald (`OPLEIDINGEN` in `_app.js`), niet in de browser. Btw: Colleo valt voorlopig onder de vrijstelling voor kleine ondernemingen; bij overschrijding van € 25.000 omzet moet dit aangepast worden (prijsvermelding en factuur).

## Aanbod, keuzes en cursistenaccounts

- **Aanbod en prijzen** staan op één plek: `functions/api/_app.js` (`PRIJS`, `ELEARNINGS`, `SESSIES`, `OPLEIDINGSJAAR`). Jaartraject €850, losse e-learning €150, avondopleiding €195.
- **Jaartraject:** bij inschrijving kiest de deelnemer e-learnings (samen max. 24 punten tellen mee) en live opleidingen (fysiek of webinar), samen minstens 40 punten. De server controleert dat. Alle live opleidingen mag hij meevolgen; de keuze dient voor planning en toegang.
- **Losse aankoop:** knop op de e-learningpagina en per opleiding op de pagina's Jaarprogramma en Avondopleidingen (`koop.js`). De knoppen voor de avondopleidingen staan voorlopig uit.
- **Toegang:** zodra een inschrijving in het beheer op "Betaald" komt, krijgt de cursist toegang tot zijn e-learnings (tabel `toegang`): jaartraject tot 31/12 van het opleidingsjaar, losse e-learning tot 31/12 van het jaar van aankoop. "Geannuleerd" neemt de toegang weer weg. Later doet de Mollie-betaling dit automatisch.
- **Inloggen:** met e-mailadres en wachtwoord op colleo.be/login. Na betaling krijgt de cursist een welkomstmail met een link (7 dagen geldig) om zijn wachtwoord te kiezen. "Wachtwoord vergeten of nog geen wachtwoord?" stuurt een nieuwe link (30 min geldig). Wachtwoorden worden versleuteld bewaard (PBKDF2, tabel `wachtwoord`). In het beheer kan je per inschrijving zelf zo'n link kopiëren. Wijzigen kan ook in het profiel.
- **Portaal per account:** `/portaal`, `/profiel`, `/les` en de e-learnings zijn enkel voor ingelogde cursisten (het team met het sitewachtwoord ziet een voorbeeldweergave). De voortgang wordt op de server bewaard (tabel `gebruiker_data`, via `sync.js` en `/api/data`), dus op elk toestel dezelfde.
- **Demo:** `/demo` toont het portaal met voorbeeldgegevens; niets is aanklikbaar of wordt bewaard.
- **E-mail versturen** gebeurt via de eigen mailbox (SMTP met TLS). Instellen in Cloudflare → Variables and Secrets: `SMTP_HOST`, `SMTP_PORT` (465), `SMTP_USER` (info@colleo.be) en `SMTP_PASS` (Secret). Zolang dat niet ingesteld is, worden er geen mails verstuurd en kopieer je de inloglink in het beheer.
- E-learning Complexe pijn: het gedeelde `ELEARNING_PASSWORD` blijft werken voor de groep van 2026.
