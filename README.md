<div align="center">

<img src="img/logo.jpg" alt="Гъз път да види! logo — a peach with eyes on an open road" width="420">

# Гъз път да види!
### *May the ass see a road!* — everything for your trip

**Day-by-day travel itineraries with visas, flights, transport, food, stays, sights and fuel costs — from live open data, with AI to fill the gaps and open data to fact-check the AI.**

[![License: MIT](https://img.shields.io/badge/license-MIT-0b6e69.svg)](LICENSE)
![No build step](https://img.shields.io/badge/build-none%20(vanilla%20JS)-f0612e)
![Languages](https://img.shields.io/badge/languages-BG%20%C2%B7%20EN%20%C2%B7%20DE%20%C2%B7%20RU-0e8a83)
![Hosting](https://img.shields.io/badge/hosting-Cloudflare%20Workers-f38020)

🇧🇬 Сайт за планиране на пътувания: маршрут по дни с визи, полети, транспорт, храна, настаняване, забележителности и разходи за гориво — от актуални онлайн данни, допълнени с AI и проверени онлайн. Оригиналът е на български; има английска, немска и руска версия.

</div>

---

## ✨ Features

| | |
|---|---|
| 🗺️ **Day-by-day itinerary** | Sights, meals, check-in/out, transfers and flights with times, on an interactive map. Pins are numbered from 1 for whatever you are viewing (whole trip, one city or one day); the program also shows each stop's number within the whole trip. |
| 🔁 **Two-way data checking** | *Online-first:* gaps or outdated data in the open-data itinerary are **filled automatically by AI**. *AI-first:* everything the AI says is **checked against open data** (Wikivoyage, OpenStreetMap, Wikidata) and, with your own key, against the web. Whatever still can't be confirmed is flagged with **links to check it yourself** (official site, phone, Google Maps, tourist office…). |
| 🛂 **Visas & documents** | Explicit visa rule per passport → destination (Wikipedia + the official sources it cites, Passport Index as a fallback), embassies, Schengen/ETA/ESTA notes. |
| ✈️ **Flights** | Airports, airlines flying the route, connections via hubs when there's no direct flight, pre-filled Google Flights / Skyscanner / Kayak searches. |
| 🚆 **Ground transport** | Live timetables (Transitous), local operators per country (DB, SNCF, 12306, Korail…), cheapest-ticket tips for children, students, pensioners, refugees and travellers with disabilities. |
| ⛽ **Fuel calculator** | Uses **actual fuel prices of the countries on your route**: EU Weekly Oil Bulletin (via fuel-prices.eu) inside Europe, GlobalPetrolPrices elsewhere, and station-level prices in France. Leave the price empty and it's filled in automatically. |
| 🏨 **Stays & food** | Hotels, hostels, B&Bs and apartments with prices and amenities; restaurants or supermarkets that match dietary preferences, sorted by your price class. |
| 💶 **Costs** | Prices in the local currency and yours, old prices adjusted for inflation (World Bank), printable day-by-day cost report, `.ics` calendar export. |
| 🌍 **4 languages** | 🇧🇬 Bulgarian (original), 🇬🇧 English, 🇩🇪 German, 🇷🇺 Russian. AI answers are generated **directly in the selected language**, so nothing is translated twice. |
| 🎞️ **Living background** | Landmark photos that slowly zoom, pan and cross-fade like a slow GIF (paused when the tab is hidden; respects *reduced motion*). |

## 🧱 How it works

```mermaid
flowchart LR
  U[Browser<br/>static site] -- open data --> OD[(Wikivoyage · OSM · Wikidata<br/>Wikipedia · Transitous · OSRM<br/>Open-Meteo · World Bank …)]
  U -- own API key, optional --> AIP[(Anthropic · OpenAI<br/>Gemini · OpenRouter)]
  U -- no key --> P[Cloudflare Worker proxy<br/>keys stored as secrets]
  P --> FREE[(free AI chain:<br/>Gemini Flash → Groq → Cerebras →<br/>Workers AI → OpenRouter :free)]
  P --> IMG[(Serper.dev · Unsplash · Pixabay<br/>+ shared KV cache)]
  P --> FUEL[(fuel-prices.eu · GlobalPetrolPrices<br/>+ KV cache)]
```

* **`/` (this folder)**: a static site with vanilla ES modules and **no build step**.
* **`travel-planner-proxy/`**: a tiny Cloudflare Worker. It holds the site's own API keys as secrets so the browser never sees them, and it caches image and fuel lookups in KV, so the same query costs a credit only once.

<details>
<summary><b>Project layout</b></summary>

```
index.html          page shell (Bulgarian source text; translated at runtime)
style.css           design system (light/dark, responsive, print)
img/                logo, favicon, optimised background photos (img/bg/*.webp)
js/main.js          form, language switch, run orchestration
js/i18n.js          language selection + gettext-style t("Bulgarian text")
js/i18n/{en,de,ru}.js  translation dictionaries
js/planner.js       itinerary from open data
js/ai.js            AI itinerary (prompts, providers, caching, JSON repair)
js/verify.js        AI ⇄ open-data cross-checking, gap filling, manual-check hints
js/live.js          data sources (Wikidata, OSM, visas, fuel, weather, routing…)
js/render.js        results UI; map.js, pics.js, report.js, links.js, bg.js
travel-planner-proxy/src/index.js   Worker: /ai, /images, /fuel
```
</details>

## 🚀 Quick start (local)

```bash
git clone https://github.com/<you>/guzputdavidi.git
cd guzputdavidi
python3 -m http.server 8765          # any static server works
# open http://127.0.0.1:8765   (ES modules don't load from file://)
```

The site works immediately: open data needs no keys. Without a key, AI features use the public proxy, but only from origins it allows (see below). For your own copy, either paste your own API key into the site (fastest) or run your own proxy.

## 🔑 Using and testing your own API keys

### Option A: keys in the browser (no server needed)

Open **⚙ AI settings** on the page, choose a provider and paste a key. Optionally do the same in **🖼 Photos**.

| Purpose | Where to get a key | Notes |
|---|---|---|
| AI: Anthropic Claude | <https://console.anthropic.com/settings/keys> | web search included |
| AI: OpenAI | <https://platform.openai.com/api-keys> | web search included |
| AI: Google Gemini | <https://aistudio.google.com/apikey> | Google Search grounding |
| AI: OpenRouter | <https://openrouter.ai/keys> | `:online` models search the web |
| Photos: Serper.dev | <https://serper.dev/> | 2,500 free searches |
| Photos: Google Programmable Search | [Cloud Console](https://console.cloud.google.com/apis/credentials) + [engine ID](https://programmablesearchengine.google.com/) | enable image search; closed to new customers, ends 1 Jan 2027 |

* Keys are sent **only** to that provider, straight from your browser. They are stored in `localStorage` **only** if you tick *Remember*.
* **Set a spending limit** on every key you paste into a browser.
* With your own key, the AI also re-checks with web search whatever open data could not confirm.
* Your key **replaces** the site's built-in one. If it is invalid, has no credit or is refused, the page says so and automatically continues with the site's free AI models / image search, so you still get a result. Clear the field to go back to the built-in service.

### Option B: your own proxy (keys stay server-side)

```bash
cd travel-planner-proxy
cp .dev.vars.example .dev.vars        # fill in the keys you have; .dev.vars is git-ignored
npx wrangler login
npx wrangler dev --port 8787          # local proxy at http://127.0.0.1:8787
```

Point the site at it by editing `PROXY` in [`js/util.js`](js/util.js) (e.g. `http://127.0.0.1:8787`). Make sure your site's origin is listed in `ALLOWED_ORIGINS` in `wrangler.toml`.

Free keys the proxy can use (any subset works; providers without a key are skipped):

| Secret | Free plan | Used for |
|---|---|---|
| `GEMINI_KEY` | [AI Studio](https://aistudio.google.com/apikey) | first model in the free AI chain |
| `GROQ_KEY`, `CEREBRAS_KEY`, `MISTRAL_KEY` | no card needed | fallbacks |
| `OPENROUTER_KEY` | only `:free` models are allowed | last fallback |
| *(none)* | Cloudflare Workers AI binding | fallback, no key |
| `SERPER_KEY`, `UNSPLASH_KEY`, `PIXABAY_KEY` | free tiers | photos |

For production, store them as **Worker secrets**, never in files:

```bash
npx wrangler secret put GEMINI_KEY
npx wrangler secret put SERPER_KEY     # …repeat for each key you have
npx wrangler kv namespace create IMG_CACHE   # put the printed id into wrangler.toml
npx wrangler deploy
```

## 🌐 Deploy on a custom domain (e.g. `guzputdavidi.org`)

1. **Buy the domain** from any registrar, or at cost through Cloudflare Registrar.
2. **Add it to Cloudflare**: *Dashboard → Add a domain*. Change the nameservers at your registrar to the two Cloudflare gives you and wait until the domain shows **Active**.
3. **Deploy the proxy**: `cd travel-planner-proxy && npx wrangler deploy`. Then set `ALLOWED_ORIGINS` in `wrangler.toml` to your real origins (`https://guzputdavidi.org,https://www.guzputdavidi.org`) and deploy again. Optionally give it its own sub-domain (`api.guzputdavidi.org`) under *Workers → your worker → Settings → Domains & Routes*. Then set `PROXY` in `js/util.js` to that URL.
4. **Deploy the site**: in this folder, uncomment the `routes` block in `wrangler.jsonc` and run `npx wrangler deploy`. Cloudflare creates the DNS records and the HTTPS certificate automatically. (`.assetsignore` keeps README, configs and the proxy source out of the public files.)
5. **Harden**: in Cloudflare enable *Always Use HTTPS*, and optionally add a rate-limiting or WAF rule for `api.` paths. Keep the per-IP limits in `wrangler.toml`.

> Prefer GitHub Pages / Netlify / Vercel for the static part? That works too: upload this folder as-is (there's no build step). The proxy still needs Cloudflare Workers, or a port to another serverless platform.

## 🐙 Publishing on GitHub without leaking secrets

1. **Create one clean repository folder.** Don't run `git init` inside a folder that holds unrelated personal files.
   ```bash
   mkdir ~/guzputdavidi && cd ~/guzputdavidi
   cp -r ~/Музика/travel-planner/. .
   cp -r ~/Музика/travel-planner-proxy ./travel-planner-proxy
   rm -rf .wrangler travel-planner-proxy/.wrangler travel-planner-proxy/.dev.vars
   ```
2. **Check what would be committed** before the first commit:
   ```bash
   git init && git add -A && git status        # .dev.vars / .env must NOT appear
   git grep -nE "AIza[0-9A-Za-z_-]{30}|sk-ant-[0-9A-Za-z_-]{20}|sk-or-[0-9A-Za-z_-]{20}|sk-[A-Za-z0-9]{32}|gsk_[0-9A-Za-z]{20}|csk-[0-9a-z]{20}"   # must print nothing
   ```
   For a thorough scan, also run [gitleaks](https://github.com/gitleaks/gitleaks): `gitleaks detect --source . -v`.
3. **Commit and push** (create the empty repo on GitHub first):
   ```bash
   git commit -m "Initial public release"
   git branch -M main
   git remote add origin git@github.com:<you>/guzputdavidi.git
   git push -u origin main
   ```
4. **On GitHub**, turn on *Settings → Code security → Secret scanning* and *Push protection*. They block pushes that contain known key formats.
5. **If a key ever leaks:** revoke or rotate it at the provider **immediately**. Deleting the commit is not enough, because forks and caches keep it.

What's safe to publish: the code, `wrangler.toml` (it lists only names of secrets), the KV namespace id and the public worker URL. What never is: `.dev.vars`, `.env*` and real keys pasted into code.

## 🌍 Translations

The UI text is written in Bulgarian and wrapped as `t("Bulgarian text {placeholder}", { placeholder })`. Each `js/i18n/<lang>.js` maps the Bulgarian text to the translation; a missing entry simply shows the Bulgarian original. To add a language:

1. Add it to `LANGS` in [`js/i18n.js`](js/i18n.js) (label, locale, English name for the AI and the translated title).
2. Copy `js/i18n/en.js` to `js/i18n/<code>.js` and translate the values.

The AI is told to answer in the selected language, and data sources (Wikidata labels, Wikipedia summaries, map search) are queried in that language too.

## 💸 Keeping AI and image costs low

* Instructions to the models are in English, which tokenizes far better than Cyrillic. Answers come back directly in the user's language.
* AI itineraries are cached in the browser for 24 h, so the same request again costs nothing.
* Anthropic system prompts use prompt caching; web searches are capped. Missing days are requested in parallel chunks.
* The targeted AI re-check runs only for data open sources couldn't confirm, and only when a web-search-capable key is present.
* Image results are cached per phrase (memory, `localStorage` for 7 days, shared KV in the proxy for 30 days). Identical in-flight queries are merged, and images load only when they scroll into view.
* Fuel prices are cached for 6–24 h in KV.

## 🙏 Credits

* Data: Wikipedia, Wikidata, Wikivoyage (CC BY-SA), OpenStreetMap contributors (ODbL), Transitous, OSRM, Open-Meteo, Nager.Date, ExchangeRate-API, World Bank, MyMemory, EU Weekly Oil Bulletin via fuel-prices.eu, GlobalPetrolPrices, prix-carburants.gouv.fr, Passport Index, Openverse.
* Map: Leaflet + OpenStreetMap tiles.
* **Background photos (`img/bg/`)** come from several sources: Unsplash (free licence), Vecteezy (free licence with attribution), and photos marked *Getty Images* or with a photographer's name. Those last ones are **copyrighted and must not be redistributed without a licence**. Before making the repository public, replace or remove any photo you don't have rights to and update the `IMAGES` list in [`js/bg.js`](js/bg.js). Good free sources include [Unsplash](https://unsplash.com), [Pexels](https://www.pexels.com) and [Wikimedia Commons](https://commons.wikimedia.org) (check each licence).

## 📄 License

Code: [MIT](LICENSE) © 2026 Kaloyan Dimitrov. Photos: see Credits.

<div align="center"><sub>Kaloyan Dimitrov, 2026</sub></div>
