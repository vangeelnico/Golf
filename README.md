# Golf – persoonlijke scorekaart (PWA)

Een snelle golf-app voor op je iPhone: scorekaart met slagenteller, Stableford, strokeplay,
matchplay singles en fourball volgens WHS, plus GPS-afstanden tot de green. De app werkt volledig
offline na de eerste keer laden, bewaart alles lokaal (IndexedDB) en kost niets: GitHub Pages,
Cloudflare Workers (gratis plan), GolfCore Free en OpenStreetMap.

Geen tracking, geen analytics, geen account. Je data blijft op je toestel. Maak geregeld een
back-up via **Instellingen → Exporteren**.

## Structuur

| Map | Inhoud |
|---|---|
| `app/` | De statische site (HTML, CSS, vanilla JS-modules, service worker, manifest). Dit wordt gepubliceerd. |
| `app/js/core/` | Pure rekenlogica: handicap (WHS), scoring, matchplay, geometrie/OSM, statistiek. |
| `worker/` | Cloudflare Worker: proxy naar de GolfCore API, met cache, quotum en toegangscode. |
| `seed/` | `ternesse.json` (staat **niet** in git, zie hieronder). |
| `test/` | Unit tests (`npm test`, Node 22, geen dependencies). |

## 1. GolfCore API-sleutel (gratis) – enkel in de Worker

1. Ga naar <https://platform.golfcore.app> en log in met een (gratis) GolfCore-account.
2. Aanvaard de API-voorwaarden en maak een sleutel aan. Je komt automatisch op het **Free-plan**:
   500 requests per maand, 10 per minuut, zonder kaart. Klik **niet** op Starter/Pro.
3. De sleutel (`gc_live_…`) wordt één keer getoond. Kopieer hem en zet hem meteen als Worker-secret
   (stap 2 hieronder). Zet hem nergens anders: niet in de app, niet in de repo, niet in een `.env`
   die je commit.

Goed om te weten uit de voorwaarden (API Service Schedule, versie 14/11/2026):
- Lokaal bewaren in je eigen app mag. Daarom haalt de app een baan één keer op en bewaart ze.
- De data **publiceren of als download aanbieden mag niet**. Daarom staat `seed/ternesse.json`
  in `.gitignore` en zit hij niet op je publieke Pages-site.
- Vermeld de bron: de app toont "Course data by GolfCore" met een link naar de baanpagina.
- Vanaf 4 december 2026 werkt de API niet meer zonder sleutel.
- Green-coördinaten van GolfCore zijn betalend. Deze app gebruikt daarom OpenStreetMap of je eigen
  aanduidingen (zie GPS).

## 2. Worker deployen (Cloudflare, gratis)

Je hebt een gratis Cloudflare-account en Node.js 20 of hoger nodig.

```bash
cd worker
```

```bash
npx wrangler login
```

Maak de KV-opslag aan (cache + teller) en zet het `id` dat je terugkrijgt in `wrangler.toml`
bij `[[kv_namespaces]]`:

```bash
npx wrangler kv namespace create GOLF_KV
```

Pas in `wrangler.toml` `ALLOWED_ORIGIN` aan naar je Pages-domein, bv. `https://jouwnaam.github.io`
(zonder pad en zonder slash). Zet daarna de twee secrets. Wrangler vraagt telkens om de waarde:

```bash
npx wrangler secret put GOLFCORE_KEY
```

Voor `APP_TOKEN` kies je zelf een lange willekeurige code, bv. via `openssl rand -hex 24`:

```bash
npx wrangler secret put APP_TOKEN
```

Deployen:

```bash
npx wrangler deploy
```

Wrangler toont je URL, bv. `https://golf-proxy.jouwnaam.workers.dev`. Vul in de app bij
**Instellingen** de Worker-URL en dezelfde `APP_TOKEN` in.

**Wat de Worker doet**
- Enkel `GET /zoek?q=` en `GET /baan?slug=` (met `&vernieuw=1` voor de knop "Vernieuwen").
- CORS staat enkel open voor `ALLOWED_ORIGIN`. Elke aanvraag moet ook de juiste `X-App-Token` meesturen.
  CORS alleen houdt een script buiten de browser niet tegen, de toegangscode wel.
- Een gedownloade baan blijft in KV tot je vernieuwt. Zoekresultaten blijven 30 dagen. Cache-hits
  kosten niets.
- Hij telt elke echte GolfCore-call per kalendermaand (UTC, zoals GolfCore) en weigert vanaf 450
  (`MAANDLIMIET`), en vanaf 8 per minuut (`MINUUTLIMIET`). Zo blijf je onder 500/10.
  KV is "eventually consistent", dus bij gelijktijdige aanvragen kan de teller er één naast zitten.
  De marge van 50 vangt dat ruim op.
- Ternesse vooraf in de cache zetten, zodat het 0 requests kost:
  ```bash
  npx wrangler kv key put "baan:ternesse-golf-country-club" --path ../seed/ternesse.json --binding GOLF_KV --remote
  ```

Logs live bekijken: `npx wrangler tail`.

## 3. Site deployen (GitHub Pages)

1. Maak een **publieke** repo op GitHub, bv. `golf` (Pages op een private repo vraagt een betalend plan).
2. Push deze map naar `main`.
3. Ga in de repo naar **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. Bij elke push naar `main` draait `.github/workflows/pages.yml`: eerst de unit tests, dan publiceert
   hij `app/` naar `https://jouwnaam.github.io/golf/`. De commit-hash komt in de service worker,
   zodat je iPhone de nieuwe versie ophaalt (sluit de app en open ze opnieuw).

De app gebruikt enkel relatieve paden. Elke reponaam werkt dus.

## 4. Installeren op je iPhone

1. Open je Pages-URL in **Safari** (niet in Chrome: enkel Safari kan op het beginscherm zetten met offline-werking).
2. Tik op **Deel** (vierkant met pijl) → **Zet op beginscherm** → **Voeg toe**.
3. Open de app via het nieuwe icoon. Ga naar **Instellingen → Importeren** en kies
   `seed/ternesse.json` (bv. via AirDrop of iCloud Drive naar Bestanden gezet). Ternesse Championship
   en Executive staan dan bovenaan als favoriet.
4. Vul bij **Spelers** je eigen handicap index in.
5. **Locatie:** bij de eerste ronde vraagt de app om je locatie: kies "Sta toe". Werkt het niet, kijk
   dan na in **Instellingen → Privacy en beveiliging → Locatievoorzieningen**: Locatievoorzieningen
   moet aan staan en bij **Safari-websites** moet "Bij gebruik van app" en **Exacte locatie** aan staan.
6. Open de app één keer met bereik. Daarna werkt ze ook zonder bereik op de baan.

Opmerkingen voor iOS:
- **Scherm aan:** de app vraagt een Wake Lock tijdens een ronde. Op een beginscherm-app werkt dat pas
  op recente iOS-versies (18.4 of hoger). Op oudere versies zet je Automatische vergrendeling tijdelijk
  langer (Instellingen → Scherm en helderheid).
- **Trillen:** iOS ondersteunt de Vibration API niet. Op Android trilt het wel.
- **Kaart offline:** de OSM-tegels die je al bekeek worden bewaard (max. 600). Open de kaart van je baan dus
  één keer thuis. GPS-afstanden zelf werken altijd offline, de kaart is daar niet voor nodig.

## Gebruik

**Ronde starten:** kies baan, layout, spelvorm, 9 of 18 holes, de starthole (1, 10 of een andere bij een
shotgun) en 1 tot 4 spelers met elk hun tee. Een gast voeg je toe met "+ Gast". Je ziet meteen de course
handicap (CH), de playing handicap (PH) en de regel die gebruikt is.

**Score-scherm:** per speler een grote **+1** na elke slag, **−1** om te corrigeren, en een aparte
putt-teller. De bolletjes (●) zijn de extra slagen op die hole. Tik op een speler om hem actief te maken:
bovenaan zie je dan de afstand van zijn tee. Elke tik wordt meteen bewaard. Tik op "Hole x ▾" om naar een
andere hole te springen en te corrigeren. Bij Stableford en matchplay kan je een hole **oprapen**.

**GPS:** voor, midden en achter van de green in meter (haversine), met de nauwkeurigheid. Boven ±15 m
verschijnt een waarschuwing. GPS draait enkel op het score-scherm en de kaart, en stopt zodra de app op de
achtergrond gaat. "Meet slag" toont de afstand vanaf het punt waar je tikte.

**Greens instellen**, per baan en layout:
1. *Baan → Greens ophalen uit OpenStreetMap* (gratis, via Overpass). De app zoekt `golf=green`-polygonen
   en `golf=hole`-lijnen binnen 1,5 km. Het holenummer komt van de `ref` van de hole-lijn, de green is de
   polygoon aan het eindpunt van die lijn. Het midden is het zwaartepunt. Voor en achter zijn de snijpunten
   van de speellijn met de green. Zonder bruikbare lijn neemt de app de punten het dichtst bij en het verst
   van de tee. Staan er twee banen op hetzelfde terrein (Championship + Executive), dan kiest de app per
   holenummer de lijn waarvan de lengte het best bij de scorekaart past, en meldt welke holes je moet nakijken.
2. *Altijd mogelijk:* "Ik sta op de green: midden opslaan" op het score-scherm, of de **Kaart** om voor,
   midden en achter aan te tikken of te verslepen. Manuele punten worden nooit overschreven door OSM.

**Baan bewerken:** par, stroke index, course rating, slope en optionele 9-holes ratings per tee. Ontbreekt
de SI van een tee (bv. Ternesse Blue), dan gebruikt de app de referentiekaart van de layout en markeert ze
met `*`. Bij "Vernieuwen" blijven je manuele aanpassingen behouden.

## Handicapregels (WHS)

Zie `app/js/core/handicap.js`, met uitleg in de code.

- **Course handicap** = HI × slope/113 + (CR − par), afgerond (x,5 naar boven; +0,5 wordt +1).
- **Playing handicap** = CH × allowance. Standaard: strokeplay en Stableford 95 %, matchplay singles 100 %,
  fourball 90 %. Aan te passen in Instellingen.
- **Matchplay:** iedereen speelt op het verschil met de laagste playing handicap (de beste speler op 0).
- **Geen course rating:** HI × slope/113 (slope 113 als ook die ontbreekt), of vul de CH manueel in.
- **9 holes:** altijd met de halve handicap index.
  - Op een 9-holes baan (Executive) is de rating van de tee al een 9-holes rating: (HI/2) × slope/113 + (CR − par).
  - 9 holes op een 18-holes baan, mét 9-holes rating van die negen: (HI/2) × slope9/113 + (CR9 − par9).
  - Zonder 9-holes rating: (HI/2) × slope18/113 + (CR18 − par18)/2. De correctie van beide negens telt
    zo exact op tot die van de 18 holes, welke negen je ook speelt.
- **Slagenverdeling:** volgens de rang van de stroke index binnen de gespeelde holes. Boven 18 (of 36)
  krijg je meerdere slagen per hole. Met een plus-handicap geef je slagen terug, te beginnen bij de
  hoogste SI.
- **Stableford:** max(0, par + extra slagen − slagen + 2). Opgeraapt = 0.
- **Matchplay-stand:** "2 up", "AS", "1 down, nog 4 te spelen", "dormie". Het einde wordt "3&2" of op de
  laatste hole "1 up" of "AS". Oprapen = hole verloren. Bij fourball telt de beste netto score per team.

## Ontwikkelen

```bash
npm test
```

```bash
npm run serve
```

Open daarna <http://localhost:8080>. Voeg je een bestand toe aan `app/`, zet het dan ook in `ASSETS` in
`app/sw.js`. Een test faalt als je het vergeet, zodat offline nooit stil breekt.

## Bronnen en licenties

- Baandata: [Course data by GolfCore](https://www.golfcore.org/developers/), onder de GolfCore API-voorwaarden.
- Kaart en greens: © [OpenStreetMap](https://www.openstreetmap.org/copyright)-bijdragers (ODbL), tegels van
  tile.openstreetmap.org (licht persoonlijk gebruik, geen massale download).
- [Leaflet](https://leafletjs.com) 1.9.4 (BSD-2-Clause) staat lokaal in `app/vendor/leaflet`.
