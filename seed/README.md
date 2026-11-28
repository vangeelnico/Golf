# Seed (niet in git)

`seed/ternesse.json` is de ruwe GolfCore-scorekaart van Ternesse Golf & Country Club
(`GET https://api.golfcore.org/v1/courses/ternesse-golf-country-club`).

Het bestand staat bewust in `.gitignore`: de GolfCore API Service Schedule verbiedt de data
te publiceren of als download aan te bieden. Een publieke repo of GitHub Pages-site is dat wel.

Gebruik:
- **In de app:** Instellingen → Importeren → kies `ternesse.json`. Beide layouts worden favoriet.
- **In de Worker-cache** (dan kost Ternesse 0 requests):
  `cd worker && npx wrangler kv key put "baan:ternesse-golf-country-club" --path ../seed/ternesse.json --binding GOLF_KV --remote`

Zelf opnieuw ophalen kan via de app (Baan → Vernieuwen) of met de Worker:
`curl -H "X-App-Token: <APP_TOKEN>" "https://golf-proxy.<jouw-subdomein>.workers.dev/baan?slug=ternesse-golf-country-club" -o seed/ternesse.json`
