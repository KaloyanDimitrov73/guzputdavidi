import { countryName, enCountry, toMins, fetchJSON, parseDate, addDays, isoDate, CURR, priceNow, THIS_YEAR, PROXY } from "./util.js?v=2026-12-11";
import { t, LANG, langName } from "./i18n.js?v=2026-12-11";
import { loadFX, countryInfo, loadInflation, fuelPricesFor, fuelFor, fuelSpec, routeCheck, airlineMatch } from "./live.js?v=2026-12-11";
import { flightSearchLinks, stayLinks, placeLinks, tourLinks, foodLinks, itineraryRefs, carRentalLinks, transitLinks, travellerReports, localTransportLinks } from "./links.js?v=2026-12-11";

export const PROVIDERS = {
  anthropic: { label: "Anthropic Claude", model: "claude-opus-5-5", keyHint: "sk-ant-…", keyUrl: "https://console.anthropic.com/settings/keys" },
  openai: { label: "OpenAI ChatGPT", model: "gpt-5", keyHint: "sk-…", keyUrl: "https://platform.openai.com/api-keys" },
  gemini: { label: "Google Gemini", model: "gemini-2.5-pro", keyHint: "AIza…", keyUrl: "https://aistudio.google.com/apikey" },
  openrouter: { label: "OpenRouter (Llama, Mistral, DeepSeek, Grok…)", model: "deepseek/deepseek-chat:online", keyHint: "sk-or-…", keyUrl: "https://openrouter.ai/keys" }
};

// Без собствен ключ: безплатните модели на сайта през проксито — веригата (Gemini Flash → Groq → Cerebras →
// Cloudflare Workers AI → безплатни модели в OpenRouter) и ключовете са в Cloudflare Worker-а (travel-planner-proxy).
export const SITE_MODEL = "site";
export const SITE_MODEL_LABEL = "безплатните модели на сайта (Gemini Flash и резервни), без търсене в интернет и с дневен лимит";
const siteError = (e) => {
  const m = String(e?.message || e);
  if (/HTTP 429/.test(m)) return t("Безплатният AI лимит на сайта е изчерпан (на минута или за деня). Опитайте по-късно или въведете собствен API ключ в „AI настройки“.");
  if (/HTTP 40[23]/.test(m)) return t("AI режимът на сайта временно не е наличен. Въведете собствен API ключ в „AI настройки“.");
  if (/HTTP 5\d\d/.test(m)) return t("Безплатните AI модели на сайта не отговориха. Опитайте отново по-късно или със собствен API ключ.");
  return m;
};

// Инструкциите към модела са на английски: по-малко токени (по-евтино и по-бързо) от кирилица;
// отговорът е на езика на сайта (langName()).
const SCHEMA = `{
 "summary": "short summary",
 "countries": [{"code":"ISO2","visa":{"status":"explicit visa rule for this passport","level":"ok|warn|bad","notes":["…"],"sources":["https://official source"]},
   "essentials":{"capital":"","currency":"ISO code","languages":"","plugs":"","emergency":"","drive":""},"holidays":[{"date":"YYYY-MM-DD","name":""}]}],
 "flights": [{"dir":"out|between|back","date":"YYYY-MM-DD","from":{"iata":"","airport":"","city":"","lat":0,"lon":0},"to":{"iata":"","airport":"","city":"","lat":0,"lon":0},
   "options":[{"airline":"","flight_no":"","dep":"HH:MM","arr":"HH:MM","price_eur":0,"tier":"budget|mid|lux","url":"airline website","notes":"baggage, age rules",
     "segments":[{"from_iata":"","from_airport":"","to_iata":"","to_airport":"","airline":"","flight_no":"","dep_date":"YYYY-MM-DD","dep":"HH:MM","arr_date":"YYYY-MM-DD","arr":"HH:MM"}],"layover":"e.g. 2 h 30 min in IST"}]}],
 "transfers": [{"from":"","to":"","date":"YYYY-MM-DD","options":[{"mode":"train|bus|ferry|…","operator":"","dep":"HH:MM","arr":"HH:MM","price_eur":0,"ticket":"cheapest ticket/pass for these travellers","url":""}],
   "car":{"km":0,"hours":0,"fuel":[{"name":"","lat":0,"lon":0}],"washes":[{"name":"","lat":0,"lon":0}],"rental":[{"company":"","price_eur_per_day":0,"url":""}]}}],
 "stays": [{"city":"","name":"","type":"hotel|motel|hostel|guest_house|apartment","stars":0,"checkin_date":"YYYY-MM-DD","checkin_time":"HH:MM","checkout_date":"YYYY-MM-DD","checkout_time":"HH:MM",
   "price_per_person_night_eur":0,"total_eur":0,"taxes_fees_eur":0,"all_inclusive_addon_eur":null,"amenities":["WiFi","Parking","Pool","Spa","Restaurant","Bar"],"url":"","reviews_url":"","image_url":"direct image URL from the official site or Google Images (not Wikimedia)","lat":0,"lon":0,
   "name_local":"original name (as on Google Maps/Booking)","price_year":${THIS_YEAR},"source_url":"page the price comes from","confidence":"high|medium|low"}],
 "days": [{"date":"YYYY-MM-DD","city":"name in the answer language","city_en":"English name","country_code":"ISO2","weather":"","items":[{"time":"HH:MM","end":"HH:MM","kind":"flight|transit|car|sight|food|stay|tour|free",
   "title":"","place":"address/district","lat":0,"lon":0,"price_eur":0,"price_local":0,"price_currency":"local ISO currency","price_year":${THIS_YEAR},"price_note":"","discount":"discounts for these travellers","hours":"opening hours on that day","url":"",
   "description":"appealing description","sight_type":"museum|religious|castle|history|nature|view|beach|market|entertainment|other","image_url":"direct image URL from the official site or Google Images (not Wikimedia)",
   "name_local":"original name (as on Google Maps)","source_url":"page with the price and hours","confidence":"high|medium|low"}]}],
 "guided_tours": [{"name":"","operator":"","price_eur":0,"url":"","program":["…"]}],
 "food_tips": ["…"],
 "references": [{"label":"","url":""}],
 "warnings": ["…"]
}`;

function systemPrompt() {
  const L = langName();
  return `You are an expert travel-planning assistant.
MOST IMPORTANT: the user's parameters and extra requirements (in the request) are MANDATORY and override everything else — dates, cities, travellers and ages, discount statuses, price class, pace, sight types, meals and dietary preferences, accommodation types, transport, guide, free text. Do not replace them with your own preferences. If something is impossible, offer the closest alternative and explain it in "warnings". The site checks the answer against these parameters automatically.
Use web search (if available) to check CURRENT data, sources in this order:
- Visas: first the Wikipedia page "Visa requirements for <demonym> citizens" and the foreign-ministry websites (of the passport country and of the destination); passportindex.org only as an alternative. State the rule explicitly, not just a link; put official links in "sources".
- Flights: websites of the national/local airlines of the destination AND international (low-cost and legacy) carriers; times and prices.
- Public transport at the destination: besides Google use local sources (e.g. Baidu Maps, 12306, Amap for China; Yandex and RZD for Russia; Naver/Kakao and Korail for Korea; Jorudan/NAVITIME for Japan; national railways in Europe). Cheapest tickets/passes for the travellers' ages and statuses (students, pensioners, refugees, people with disabilities).
- Sights: the official website first (hours, prices, discounts), then Google.
- Hotels with prices (per person/night and total incl. taxes), restaurants/supermarkets matching the dietary preferences, guides and organised tours.
Prices: give them in the LOCAL currency ("price_local" + "price_currency") and in EUR ("price_eur"). If a price is from a past year, put the year in "price_year" and an inflation-adjusted estimate for today in "price_eur". Never invent prices — if you cannot verify one, leave it null, say so in "price_note" and "warnings".
Verifiability: for every place (sight, restaurant, hotel) give "name_local" (original name as on Google Maps), "source_url" (where price/hours come from) and "confidence": "high" only if you verified price and opening hours in a current source and the place is open on that date; "low" if not verified.
Flights: NEVER invent flights, flight numbers or times. List only flights you actually found (airline/airport website or a flight search) and put that page in "url"; if you cannot find a real flight for a leg, keep the leg with "options": []. The "flight" items in "days" must be exactly the first option of "flights" (same airline, flight number, times). If there is no direct flight, give full connections (e.g. Sofia → Istanbul → Beijing) — each leg in "segments" with date, departure and arrival time (local) and flight number; the same for the return. "out" and "back" are mandatory when the distance requires flying.
Price class: order EVERY list (flights, stays, restaurants, transport, tours, sights) so the first suggestions match the chosen class — budget: cheapest first; mid: mid-range; lux: luxury/business first.
Images ("image_url"): direct link to an image from the official site or Google Images results — NOT Wikimedia Commons/Wikipedia.
Write ALL human-readable text in ${L} (titles, descriptions, notes, opening hours, discounts, warnings, city names); the original name only in "name_local". Give lat/lon for every place. Cover EVERY day from the departure date to the return date inclusive ("days" has EXACTLY one element per date listed in the request), with times for everything. Do not shorten or summarise days. "stays" covers all nights.
Answer ONLY with one valid JSON object (no markdown), following this schema:
${SCHEMA}`;
}

const PACE = { relaxed: "relaxed (2 sights/day)", balanced: "balanced (3 sights/day)", packed: "packed (4+ sights/day)" };
const MEALS = { breakfast: "breakfast", lunch: "lunch", dinner: "dinner" };
const STAYS = { hotel: "hotel", motel: "motel", hostel: "hostel", guest_house: "guest house", apartment: "apartment/Airbnb", camping: "camping" };
const PREFS = { vegetarian: "vegetarian", vegan: "vegan", halal: "halal", kosher: "kosher", gluten_free: "gluten-free", local: "local cuisine" };
// Етикети за потребителя (на езика на сайта)
const MEALS_BG = { breakfast: "закуска", lunch: "обяд", dinner: "вечеря" };
const STAYS_BG = { hotel: "хотел", motel: "мотел", hostel: "хостел", guest_house: "къща за гости", apartment: "апартамент/Airbnb", camping: "къмпинг" };
const PACE_BG = { relaxed: "спокойно (2 забележителности/ден)", balanced: "балансирано (3 забележителности/ден)", packed: "наситено (4+ забележителности/ден)" };
const KIND_EN = { museum: "museums & galleries", religious: "temples & churches", castle: "castles & palaces", history: "history & monuments", nature: "nature & parks", view: "viewpoints", beach: "beaches", market: "markets", entertainment: "entertainment", other: "other" };

export function tripDates(f) {
  const out = [];
  for (let d = parseDate(f.start); d <= parseDate(f.end); d = addDays(d, 1)) out.push(isoDate(d));
  return out;
}
const dateList = (dates) => dates.map((d, i) => `Day ${i + 1}: ${d} (${parseDate(d).toLocaleDateString("en-GB", { weekday: "long" })})`).join("\n");
const travellerText = (x, i) => `traveller ${i + 1}: ${x.age ?? "?"} y${[x.student && "student", x.pensioner && "pensioner", x.refugee && "refugee / international protection", x.disabled && "person with a disability (accessibility, companion discounts)"].filter(Boolean).map((s) => `, ${s}`).join("")}`;
const carText = (f) => {
  const c = f.car || {};
  const sp = fuelSpec(c.fuelType), u = c.fuelType === "cng" ? "kg" : "l";
  const name = { diesel: "diesel", lpg: "LPG (autogas) — route only via LPG stations", cng: "CNG (compressed natural gas, priced per kg) — route only via CNG stations" }[c.fuelType] || "petrol (Euro 95)";
  return `consumption ${c.cons ?? sp.cons} ${u}/100 km${c.cons == null ? " (default)" : ""}, tank ${c.tank ?? sp.tank} ${u}, fuel: ${name}${c.fuel ? `, user fuel price ${c.fuel} €/${u}` : ", use CURRENT fuel prices of each destination country"}`;
};

function userPrompt(f) {
  const dates = tripDates(f);
  const perDay = { relaxed: 2, balanced: 3, packed: 4 }[f.pace];
  return `${f.notes ? `USER'S EXTRA REQUIREMENTS (highest priority — follow literally): ${f.notes}

` : ""}PARAMETERS — all mandatory:
Departure from: ${f.origin}
Passport/ID: ${enCountry(f.passport)} (${f.passport})
Destinations (in order): ${f.dests.map((d) => `${enCountry(d.code)} (${d.code})${d.cities.length ? ` – mandatory cities: ${d.cities.join(", ")}` : " – choose the best cities"}`).join("; ")}
Dates: ${f.start} – ${f.end} = ${dates.length} days / ${f.nights} nights; flexibility: ${f.flex ? `±${f.flex} days — check and suggest the cheapest flight dates` : "exact dates"}
Travellers (${f.travellers.length}): ${f.travellers.map(travellerText).join("; ")}
Price class / cabin: ${({ budget: "BUDGET — cheapest options first, economy", mid: "MID — mid-range first, premium economy", lux: "LUXURY — luxury first, business class" })[f.budget]}
Pace: ${PACE[f.pace]} — ${perDay} sights per full day
Sight types (prefer these): ${f.sightKinds.map((k) => KIND_EN[k] || k).join(", ") || "any"}
Food: ${({ restaurants: "restaurants", supermarkets: "supermarkets", both: "restaurants + supermarket for lunch" })[f.food.mode]}; meals every day (each a separate "food" item): ${f.food.meals.map((m) => MEALS[m]).join(", ")}; places near: ${f.food.near === "hotel" ? "the hotel" : "the sights"}; preferences: ${f.food.prefs.map((p) => PREFS[p]).join(", ") || "none"}
Accommodation (ONLY these types, "type" ∈ ${f.stayTypes.join("|")}): ${f.stayTypes.map((x) => STAYS[x] || x).join(", ")}
Transport: ${({ public: "ONLY public transport (no car, no \"car\" items)", car: "car", mixed: "car and public transport (comparison)" })[f.transport]}${f.transport !== "public" ? `; ${carText(f)}` : ""}
Guide: ${({ none: "no guide", guide: "private local guide (at least one \"tour\" item per city)", group: "organised group/tour (at least one \"tour\" item per city)" })[f.tour]}
Answer language: ${langName()}
Today: ${new Date().toISOString().slice(0, 10)}.

Plan the WHOLE trip — "days" must have ${dates.length} elements, exactly for these dates:
${dateList(dates)}

Before answering, check every requirement above one by one and fix the itinerary if any is not met.`;
}

// Follow-up request for days the model left out (long trips, truncated answers).
function daysPrompt(f, missing, plan) {
  const known = plan.days.map((d) => `${d.date}: ${d.city}`).join("; ");
  const stays = plan.stops.map((s) => `${s.city.name}: ${s.stay?.[0]?.name || "?"}`).join("; ");
  return `${userPrompt(f)}

Already planned days: ${known || "none"}. Hotels: ${stays || "none"}.
Now give ONLY the missing days (${missing.length}): ${missing.join(", ")} — continue the route logically (same cities/hotels, no repeated sights).
Answer ONLY with JSON: {"days":[ … ]} — each day following the "days" schema of the system instructions.`;
}

async function callAnthropic(key, model, sys, user, onStatus) {
  const { default: Anthropic } = await import("https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.8.0/+esm");
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  const messages = [{ role: "user", content: user }];
  let text = "";
  try {
    for (let turn = 0; turn < 5; turn++) {
      const stream = client.beta.messages.stream({
        model, max_tokens: 64000, output_config: { effort: "medium" },
        betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        // Системните инструкции се кешират — следващите заявки (липсващи дни, корекции, проверка) струват по-малко.
        system: [{ type: "text", text: sys, cache_control: { type: "ephemeral" } }],
        tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 8 }], messages
      });
      stream.on("contentBlock", (b) => { if (b.type === "server_tool_use") onStatus(t("Търсене: {q}", { q: b.input?.query ?? "…" })); });
      stream.on("text", (d) => { text += d; onStatus(t("Генериране… {n} знака", { n: text.length })); });
      const msg = await stream.finalMessage();
      if (msg.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: msg.content }); continue; }
      if (msg.stop_reason === "refusal") throw new Error(t("Моделът отказа заявката."));
      if (msg.stop_reason === "max_tokens") throw new Error(t("Отговорът е твърде дълъг — опитайте с по-кратко пътуване."));
      break;
    }
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error(t("Невалиден API ключ (Anthropic)."));
    if (e instanceof Anthropic.RateLimitError) throw new Error(t("Твърде много заявки — опитайте след малко."));
    if (e instanceof Anthropic.APIError) throw new Error(`Anthropic ${e.status}: ${e.message}`);
    throw e;
  }
  return text;
}

// fetchJSON с разбираеми грешки за собствен ключ (невалиден ключ, без кредит, лимит).
async function ownFetch(name, url, opts) {
  try { return await fetchJSON(url, opts); }
  catch (e) {
    const m = String(e?.message || e);
    if (/HTTP 40[13]/.test(m) || /HTTP 400/.test(m) && /api.?key|API_KEY_INVALID/i.test(m)) throw new Error(t("Невалиден API ключ ({p}).", { p: name }));
    if (/HTTP 402/.test(m)) throw new Error(t("Няма кредит по сметката ({p}).", { p: name }));
    if (/HTTP 429/.test(m)) throw new Error(t("Твърде много заявки — опитайте след малко."));
    throw e;
  }
}

async function callOpenAI(key, model, sys, user, onStatus) {
  onStatus(t("Заявка към OpenAI (с уеб търсене)… може да отнеме няколко минути."));
  const d = await ownFetch("OpenAI", "https://api.openai.com/v1/responses", { timeout: 600000, cache: false, init: {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, instructions: sys, input: user, tools: [{ type: "web_search" }], max_output_tokens: 64000, reasoning: { effort: "medium" } })
  } });
  return (d.output || []).filter((o) => o.type === "message").flatMap((o) => o.content).filter((c) => c.type === "output_text").map((c) => c.text).join("");
}

async function callGemini(key, model, sys, user, onStatus) {
  onStatus(t("Заявка към Gemini (с Google търсене)…"));
  const d = await ownFetch("Gemini", `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { timeout: 600000, cache: false, init: {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents: [{ role: "user", parts: [{ text: user }] }], tools: [{ google_search: {} }], generationConfig: { maxOutputTokens: 65536 } })
  } });
  return (d.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
}

async function callOpenRouter(key, model, sys, user, onStatus) {
  const viaSite = !key;
  onStatus(viaSite ? t("Заявка към безплатния AI модел на сайта… може да отнеме няколко минути.") : t("Заявка към OpenRouter…"));
  const url = viaSite ? `${PROXY}/ai` : "https://openrouter.ai/api/v1/chat/completions";
  const headers = viaSite ? { "Content-Type": "application/json" }
    : { "Content-Type": "application/json", Authorization: `Bearer ${key}`, "X-Title": "Gaz pat da vidi" };
  let d;
  try {
    // Веригата от безплатни модели може да опита няколко модела един след друг → по-дълъг таймаут.
    d = await fetchJSON(url, { timeout: viaSite ? 900000 : 600000, cache: false, init: {
      method: "POST", headers,
      body: JSON.stringify({ model: viaSite ? SITE_MODEL : model, max_tokens: viaSite ? 65536 : 32000, messages: [{ role: "system", content: sys }, { role: "user", content: user }] })
    } });
  } catch (e) {
    if (viaSite) throw new Error(siteError(e));
    if (/HTTP 401/.test(e.message)) throw new Error(t("Собственият API ключ за OpenRouter е невалиден или изтрит. Въведете нов ключ в „AI настройки“ или изтрийте полето, за да се използва моделът на сайта."));
    throw e;
  }
  if (viaSite && d.site_model) onStatus(d.web_search ? t("Отговор от {m} (с уеб търсене)…", { m: d.site_model }) : t("Отговор от {m} (без уеб търсене — данните се проверяват)…", { m: d.site_model }));
  return d.choices?.[0]?.message?.content || "";
}

const DIRECT = { anthropic: callAnthropic, openai: callOpenAI, gemini: callGemini, openrouter: callOpenRouter };
// Собственият ключ замества безплатните модели на сайта. Ако ключът е невалиден, без права или без кредит —
// ясно съобщение и автоматично продължаване с моделите на сайта (за да не остане потребителят без маршрут).
let ownKeyBroken = "";
const KEY_ERR = /(HTTP|Anthropic) 40[13]|Невалиден API ключ|Няма кредит|невалиден или изтрит|invalid.?api.?key|authentication|permission|credit|billing|quota/i;
async function callAny(provider, key, model, sys, user, onStatus) {
  if (!key) return callOpenRouter("", SITE_MODEL, sys, user, onStatus);
  if (ownKeyBroken === `${provider}|${key}`) return callOpenRouter("", SITE_MODEL, sys, user, onStatus);
  try { return await DIRECT[provider](key, model, sys, user, onStatus); }
  catch (e) {
    if (!KEY_ERR.test(String(e?.message || e))) throw e;
    ownKeyBroken = `${provider}|${key}`;
    onStatus(t("Собственият API ключ ({p}) не работи: {err} Продължава се с безплатните модели на сайта.", { p: PROVIDERS[provider]?.label || provider, err: String(e.message).slice(0, 160) }));
    console.warn("own AI key failed:", e.message);
    return callOpenRouter("", SITE_MODEL, sys, user, onStatus);
  }
}
const CALLERS = new Proxy({}, { get: (_, provider) => (key, model, sys, user, onStatus) => callAny(provider, key, model, sys, user, onStatus) });

// Single targeted request (data check / gap filling in verify.js) → parsed JSON.
export async function askAI(provider, key, model, sys, user, onStatus) {
  const text = await CALLERS[provider](key, model, sys, user, onStatus);
  try { return extractJSON(text); } catch {}
  try { return await repairWithAI(provider, key, model, text, onStatus); } catch { throw new Error(t("AI отговорът при проверката не е валиден JSON.")); }
}

// Tolerant JSON extraction: the model may wrap the object in prose / markdown fences (often several,
// with web-search narration), use typographic quotes, leave trailing commas or stop mid-object.
export function extractJSON(text) {
  text = String(text || "").replace(/^﻿/, "");
  const candidates = [];
  for (const m of text.matchAll(/```(?:json|JSON)?\s*([\s\S]*?)```/g)) candidates.push(m[1]);
  candidates.push(...balancedObjects(text), text);
  let best = null;
  for (const c of candidates) {
    const v = tryParse(c);
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const score = Object.keys(v).length + (v.days ? 1000 : 0);
      if (!best || score > best.score) best = { v, score };
    }
  }
  if (best) return best.v;
  throw new SyntaxError("No valid JSON object in AI response");
}

// Top-level {...} blocks (string-aware), plus an unterminated tail block if the output was cut off.
function balancedObjects(text) {
  const out = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"' && depth > 0) inStr = true;
    else if (ch === "{") { if (depth++ === 0) start = i; }
    else if (ch === "}" && depth > 0 && --depth === 0) { out.push(text.slice(start, i + 1)); start = -1; }
  }
  if (depth > 0 && start >= 0) out.push(text.slice(start));
  return out.sort((a, b) => b.length - a.length);
}

function tryParse(s) {
  s = s.trim();
  try { return JSON.parse(s); } catch {}
  const fixed = repairJSON(s);
  try { return JSON.parse(fixed); } catch {}
  try { return JSON.parse(closeTruncated(fixed)); } catch {}
  return null;
}

// Fix the usual LLM JSON mistakes, walking the text so string contents stay intact.
function repairJSON(s) {
  let out = "", inStr = false, smart = false;
  for (let i = 0; i < s.length; i++) {
    let ch = s[i];
    if (!inStr) {
      smart = ch === "\u201C" || ch === "\u201D";
      if (ch === "/" && s[i + 1] === "/") { while (i < s.length && s[i] !== "\n") i++; continue; }
      if (ch === "/" && s[i + 1] === "*") { const e = s.indexOf("*/", i + 2); i = e < 0 ? s.length : e + 1; continue; }
      if (ch === "“" || ch === "”") ch = '"'; // “ ” used as JSON delimiters
      if (ch === '"') inStr = true;
      else if (ch === ",") { // trailing comma before } or ]
        let j = i + 1; while (/\s/.test(s[j] || "")) j++;
        if (s[j] === "}" || s[j] === "]") continue;
      }
      out += ch;
      continue;
    }
    if (ch === "\\") { out += ch + (s[i + 1] ?? ""); i++; continue; }
    if (ch === "\n") { out += "\\n"; continue; }
    if (ch === "\r") continue;
    if (ch === "\t") { out += "\\t"; continue; }
    if (smart && (ch === "\u201C" || ch === "\u201D")) ch = '"';
    if (ch === '"') {
      // A quote is the end of the string only if JSON structure follows; otherwise it is an
      // unescaped quote inside the text (e.g. Bulgarian „Име" closed with a plain ").
      let j = i + 1; while (s[j] === " " || s[j] === "\t" || s[j] === "\r" || s[j] === "\n") j++;
      if (j >= s.length || /[,:}\]]/.test(s[j])) { inStr = false; out += ch; } else out += '\\"';
      continue;
    }
    out += ch;
  }
  return out;
}

// Close a cut-off object: drop the incomplete last value and append the missing brackets.
function closeTruncated(s) {
  const stack = [];
  let inStr = false, esc = false, lastSafe = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === "{" || ch === "[") stack.push(ch === "{" ? "}" : "]");
    else if (ch === "}" || ch === "]") { stack.pop(); lastSafe = i + 1; }
    else if (ch === ",") lastSafe = i;
  }
  if (!stack.length && !inStr) return s;
  // recompute the bracket stack up to the last safe cut
  const cut = s.slice(0, lastSafe).replace(/,\s*$/, "");
  const st = [];
  inStr = false; esc = false;
  for (const ch of cut) {
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === "{" || ch === "[") st.push(ch === "{" ? "}" : "]");
    else if (ch === "}" || ch === "]") st.pop();
  }
  return cut + st.reverse().join("");
}

// Last resort: ask the model to re-emit its own answer as strict JSON.
async function repairWithAI(provider, key, model, text, onStatus) {
  onStatus(t("AI отговорът не е валиден JSON — повторно форматиране…"));
  const sys = "You convert text to strict, valid JSON. Output ONLY the JSON object — no markdown fences, no comments, no explanations. Do not search the web. Keep all content and languages unchanged; escape quotes inside strings; remove trailing commas; if the input is cut off, close it validly.";
  return extractJSON(await CALLERS[provider](key, model, sys, `Convert this into one valid JSON object:\n\n${text.slice(0, 400000)}`, onStatus));
}

const num = (x) => (x === null || x === undefined || x === "" || isNaN(+x) ? null : +x);

// AI price → {priceEur (today), priceObj (local), priceYear, priceOld}
function aiPrice(it, code) {
  const eur = num(it.price_eur), local = num(it.price_local), cur = (it.price_currency || "").toUpperCase();
  const year = num(it.price_year);
  const priceObj = local != null && /^[A-Z]{3}$/.test(cur) ? { amount: local, currency: cur } : null;
  if (priceObj && year && year < THIS_YEAR) {
    const pn = priceNow(priceObj, year, code);
    if (pn?.factor) return { priceEur: pn.eurToday, priceOld: pn.eur, priceObj, priceYear: year };
  }
  return { priceEur: eur ?? (priceObj ? priceNow(priceObj, null, code)?.eur ?? null : null), priceObj, priceYear: year };
}

// Проверка на AI отговора спрямо параметрите от формата → списък с нарушения (на езика на сайта; разбира се и от модела).
function compliance(j, f) {
  const out = [];
  const days = j.days || [];
  const low = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  for (const d of f.dests) {
    if (!days.some((x) => x.country_code === d.code)) out.push(t("Няма дни в {country}.", { country: countryName(d.code) }));
    for (const c of d.cities) {
      const lc = low(c);
      if (!days.some((x) => [x.city, x.city_en].some((n) => n && (low(n).includes(lc) || lc.includes(low(n)))))) out.push(t("Липсва задължителният град „{city}“ ({country}).", { city: c, country: countryName(d.code) }));
    }
  }
  const stayList = f.stayTypes.map((x) => t(STAYS_BG[x] || x)).join(", ");
  for (const s of j.stays || []) if (s.type && !f.stayTypes.includes(s.type)) out.push(t("Настаняване „{name}“ е {type}, а избраните видове са: {list}.", { name: s.name, type: t(STAYS_BG[s.type] || s.type), list: stayList }));
  if (f.nights > 0 && !(j.stays || []).length) out.push(t("Няма настаняване за нощувките."));
  if (f.transport === "public") days.forEach((d) => { if ((d.items || []).some((i) => i.kind === "car")) out.push(t("{date}: използвана е кола, а е избран само обществен транспорт.", { date: d.date })); });
  const perDay = { relaxed: 2, balanced: 3, packed: 4 }[f.pace];
  days.slice(1, -1).forEach((d) => {
    const items = d.items || [];
    const food = items.filter((i) => i.kind === "food").length, sights = items.filter((i) => i.kind === "sight").length;
    if (food < f.food.meals.length) out.push(t("{date}: {n} хранения вместо {m} ({list}).", { date: d.date, n: food, m: f.food.meals.length, list: f.food.meals.map((m) => t(MEALS_BG[m])).join(", ") }));
    if (sights < perDay - 1 || (f.pace !== "packed" && sights > perDay + 1)) out.push(t("{date}: {n} забележителности при избрано темпо „{pace}“.", { date: d.date, n: sights, pace: t(PACE_BG[f.pace]) }));
  });
  if (f.tour !== "none" && !days.some((d) => (d.items || []).some((i) => i.kind === "tour")) && !(j.guided_tours || []).length)
    out.push(t("Избрано е „{tour}“, но в програмата няма тур/гид.", { tour: f.tour === "guide" ? t("частен гид") : t("организирана група") }));
  return out;
}

function fixPrompt(f, issues, j) {
  const known = (j.days || []).map((d) => `${d.date}: ${d.city}`).join("; ");
  return `${userPrompt(f)}

Your previous itinerary (days: ${known}) does NOT meet these user requirements:
${issues.map((x, i) => `${i + 1}. ${x}`).join("\n")}
Fix them. Answer ONLY with JSON: {"days":[ … only the days that change, complete per schema … ], "stays":[ … all accommodation if it changes, otherwise an empty array … ]}.`;
}

// Кеш на AI маршрутите в браузъра (24 ч): същата заявка отново = 0 кредита и мигновен резултат.
const CACHE_TTL = 24 * 3600 * 1000;
const cacheKey = (f, provider, model) => {
  const s = JSON.stringify({ f: { ...f, lang: LANG }, provider, model, v: 3 });
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return `wl-aiplan:${(h >>> 0).toString(36)}`;
};
const cacheGet = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v && Date.now() - v.t < CACHE_TTL ? v.j : null; } catch { return null; } };
const cachePut = (k, j) => {
  if (ownKeyBroken) return;   // маршрут от резервните модели не се пази под собствения ключ
  try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), j })); }
  catch {   // пълно хранилище → изтриваме старите маршрути
    try { Object.keys(localStorage).filter((x) => x.startsWith("wl-aiplan:")).forEach((x) => localStorage.removeItem(x)); localStorage.setItem(k, JSON.stringify({ t: Date.now(), j })); } catch { /* без кеш */ }
  }
};

export async function buildAIPlan(f, provider, key, model, onStatus) {
  onStatus(t("Валути и инфлация…"));
  const codes = [...new Set(f.dests.map((d) => d.code))];
  // Подготовката (валути, инфлация, горива) върви паралелно със заявката към AI.
  const prep = (async () => {
    await loadFX().catch(() => {});
    const [home, ...dest] = await Promise.all([f.passport, ...codes].map((c) => countryInfo(c).catch(() => ({}))));
    CURR.homeCode = f.passport; CURR.home = home.currencies?.[0] || "EUR"; CURR.byCountry = {};
    codes.forEach((c, i) => { if (dest[i].currencies?.[0]) CURR.byCountry[c] = dest[i].currencies[0]; });
    await loadInflation(codes).catch(() => {});
    return f.transport !== "public" ? fuelPricesFor([...new Set([...codes, f.passport])], f.car?.fuelType).catch(() => ({})) : {};
  })();
  const ck = cacheKey(f, provider, model);
  let j = cacheGet(ck);
  const cached = !!j;
  if (!j) {
    const text = await CALLERS[provider](key, model, systemPrompt(), userPrompt(f), onStatus);
    try { j = extractJSON(text); } catch {
      try { j = await repairWithAI(provider, key, model, text, onStatus); }
      catch { const e = new Error(t("AI отговорът не е валиден JSON.")); e.raw = text; throw e; }
    }
  } else onStatus(t("AI маршрутът е взет от кеша (същата заявка в последните 24 ч) — без нови разходи."));
  const fuel = await prep;
  let plan = normalize(j, f, fuel);
  // Цялото пътуване: липсващите дати се искат наведнъж — на части по 7 дни, паралелно (по-бързо от последователни заявки).
  const want = tripDates(f);
  for (let round = 1; round <= 2 && !cached; round++) {
    const have = new Set(plan.days.map((d) => d.date));
    const missing = want.filter((d) => !have.has(d));
    if (!missing.length) break;
    onStatus(t("AI пропусна {n} дни — допълване ({r}/2)…", { n: missing.length, r: round }));
    const chunks = [];
    for (let i = 0; i < missing.length; i += 7) chunks.push(missing.slice(i, i + 7));
    const res = await Promise.allSettled(chunks.map((ch) => CALLERS[provider](key, model, systemPrompt(), daysPrompt(f, ch, plan), onStatus).then(extractJSON)));
    const add = res.flatMap((r) => (r.status === "fulfilled" ? r.value.days || [] : [])).filter((d) => missing.includes(d.date));
    res.filter((r) => r.status === "rejected").forEach((r) => plan.warnings.push(t("Допълване на липсващите дни: {m}", { m: r.reason?.message || r.reason })));
    if (!add.length) break;
    j.days = [...(j.days || []).filter((d) => want.includes(d.date)), ...add].sort((a, b) => a.date.localeCompare(b.date));
    plan = normalize(j, f, fuel);
  }
  // Спазени ли са всички параметри на потребителя? При нарушения — една заявка за корекция.
  let issues = compliance(j, f);
  plan.complianceFixed = -1;
  if (issues.length && !cached) {
    onStatus(t("AI маршрутът не спазва {n} от изискванията ви — корекция…", { n: issues.length }));
    try {
      const fix = extractJSON(await CALLERS[provider](key, model, systemPrompt(), fixPrompt(f, issues, j), onStatus));
      const byDate = new Map((fix.days || []).filter((d) => want.includes(d.date)).map((d) => [d.date, d]));
      if (byDate.size) j.days = [...(j.days || []).filter((d) => !byDate.has(d.date)), ...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
      if (fix.stays?.length) j.stays = fix.stays;
      const before = issues.length;
      plan = normalize(j, f, fuel);
      issues = compliance(j, f);
      plan.complianceFixed = Math.max(0, before - issues.length) || -1;
    } catch (e) { plan.warnings.push(t("Корекция спрямо изискванията: {m}", { m: e.message })); }
  }
  if (!cached) cachePut(ck, j);
  plan.cached = cached;
  plan.compliance = issues;
  const left = want.filter((d) => !plan.days.some((x) => x.date === d));
  if (left.length) plan.warnings.push(t("AI не върна програма за: {list}.", { list: left.join(", ") }));
  await checkAIFlights(plan, onStatus).catch((e) => plan.warnings.push(t("Проверка на полетите: {m}", { m: e.message })));
  return plan;
}

function normalize(j, f, fuel = {}) {
  const adults = f.travellers.filter((x) => x.age >= 16).length || 1;
  const childAges = f.travellers.filter((x) => x.age < 16).map((x) => x.age);
  const plan = { source: "ai", generated: new Date().toISOString(), form: f, summary: j.summary, warnings: [...(j.warnings || [])], foodTips: j.food_tips || [], fuel };
  plan.countries = f.dests.map((d) => {
    const c = (j.countries || []).find((x) => x.code === d.code) || {};
    if (!CURR.byCountry[d.code] && c.essentials?.currency) CURR.byCountry[d.code] = c.essentials.currency;
    const en = enCountry(d.code);
    return { code: d.code, name: countryName(d.code), en, visa: c.visa, reports: travellerReports(d.code, en, countryName(d.code), f.nights + 1, f.start),
      info: { ...c.essentials, currencies: CURR.byCountry[d.code] ? [CURR.byCountry[d.code]] : [] },
      holidays: (c.holidays || []).map((h) => ({ date: h.date, localName: h.name, name: h.name })),
      refs: itineraryRefs(en, countryName(d.code), f.nights + 1, f.start) };
  });
  const seenDates = new Set();
  j.days = (j.days || []).filter((d) => d.date && !seenDates.has(d.date) && seenDates.add(d.date)).sort((a, b) => a.date.localeCompare(b.date));
  plan.days = j.days.map((d, i) => ({
    n: i + 1, date: d.date, city: d.city || "", code: d.country_code || f.dests[0].code, holiday: null,
    weather: null, weatherText: d.weather,
    items: (d.items || []).map((it) => ({
      time: toMins(it.time) ?? 9 * 60, end: toMins(it.end), kind: it.kind || "sight", title: it.title || "", place: it.place || "",
      lat: num(it.lat), lon: num(it.lon), ...aiPrice(it, d.country_code || f.dests[0].code), priceText: it.price_note || "", discount: it.discount ? [it.discount] : [],
      hours: it.hours || "", url: it.url || "", desc: it.description || "", nameLocal: it.name_local || "", source: it.source_url || "", confidence: (it.confidence || "").toLowerCase(), sightKind: it.kind === "sight" ? (it.sight_type || "other") : null, image: it.image_url || "",
      free: it.kind === "free",
      links: ["sight", "food", "stay"].includes(it.kind) ? placeLinks(it.title, d.city || "", num(it.lat), num(it.lon)).slice(0, 2) : []
    })).sort((a, b) => a.time - b.time)
  }));
  const cities = [...new Set(plan.days.map((d) => d.city).filter(Boolean))];
  plan.stops = cities.map((c) => {
    const ds = plan.days.filter((d) => d.city === c);
    const st = (j.stays || []).filter((s) => s.city === c);
    const nights = st[0]?.checkin_date && st[0]?.checkout_date ? Math.round((parseDate(st[0].checkout_date) - parseDate(st[0].checkin_date)) / 86400000) : Math.max(0, ds.length - 1);
    return {
      city: { name: c, page: j.days.find((d) => d.city === c)?.city_en || c }, code: ds[0].code, from: st[0]?.checkin_date || ds[0].date, to: ds.at(-1).date, days: ds.length, nights,
      stay: st.map((s) => ({ name: s.name, kind: s.type, stars: s.stars, checkinTime: s.checkin_time, checkoutTime: s.checkout_time, perPersonNight: num(s.price_per_person_night_eur),
        total: num(s.total_eur), taxes: num(s.taxes_fees_eur), allInclusive: num(s.all_inclusive_addon_eur), amenities: s.amenities || [], url: s.url, image: s.image_url, lat: num(s.lat), lon: num(s.lon),
        nameLocal: s.name_local || "", source: s.source_url || "", confidence: (s.confidence || "").toLowerCase(), priceYear: num(s.price_year),
        links: [s.reviews_url && { label: t("Отзиви"), url: s.reviews_url }, ...placeLinks(s.name, c, num(s.lat), num(s.lon)).slice(0, 2)].filter(Boolean) })),
      stayLinks: stayLinks(j.days.find((d) => d.city === c)?.city_en || c, st[0]?.checkin_date || ds[0].date, st[0]?.checkout_date || isoDate(addDays(parseDate(ds[0].date), Math.max(1, nights))), adults, childAges, f.stayTypes, ds[0].code, f.budget)
    };
  });
  plan.flights = (j.flights || []).map((fl) => ({
    dir: fl.dir, date: fl.date, fromLabel: fl.from?.city, options: fl.options || [], code: fl.dir === "back" ? f.dests.at(-1).code : f.dests[0].code,
    fromAirports: fl.from ? [{ iata: fl.from.iata, name: `${fl.from.airport || ""}${fl.from.city ? `, ${fl.from.city}` : ""}`, lat: num(fl.from.lat), lon: num(fl.from.lon) }] : [],
    toAirports: fl.to ? [{ iata: fl.to.iata, name: `${fl.to.airport || ""}${fl.to.city ? `, ${fl.to.city}` : ""}`, lat: num(fl.to.lat), lon: num(fl.to.lon) }] : [],
    links: flightSearchLinks({ from: fl.from?.iata || fl.from?.city || "", to: fl.to?.iata || fl.to?.city || "", date: fl.date, ret: f.end, adults, childAges, budget: f.budget, flex: f.flex, oneWay: true })
  }));
  plan.ageWarnings = [];
  // Кола: разход/резервоар — въведените или стандартните; горивото — въведената цена или АКТУАЛНАТА цена в държавите по отсечката.
  const type = f.car?.fuelType || "petrol", spec = fuelSpec(type);
  const cons = f.car?.cons ?? spec.cons, tank = f.car?.tank ?? spec.tank;
  const codeOfCity = (name) => plan.days.find((d) => d.city === name)?.code;
  plan.transfers = (j.transfers || []).map((tr) => {
    const code = codeOfCity(tr.to) || f.dests[0].code;
    let car = null;
    if (tr.car && num(tr.car.km)) {
      const ff = f.car?.fuel ? null : fuelFor(fuel, [...new Set([codeOfCity(tr.from), code].filter(Boolean))], type);
      const price = f.car?.fuel ?? ff?.price ?? spec.fallback;
      const litres = +(num(tr.car.km) * cons / 100).toFixed(1);
      car = { ...tr.car, km: num(tr.car.km), litres, cost: +(litres * price).toFixed(2), perFill: +(Math.min(tank, litres) * price).toFixed(2), cons, tank, consDefault: f.car?.cons == null, tankDefault: f.car?.tank == null,
        fuelPrice: +(+price).toFixed(3), fuelType: type, fuelAuto: !f.car?.fuel && !!ff, fuelDerived: !f.car?.fuel && !!ff?.derived, fuelEstimated: !f.car?.fuel && !ff, fuelInfo: ff?.info || [] };
    }
    return { ...tr, code, localLinks: localTransportLinks(code, { name: tr.from }, { name: tr.to }, tr.date), transitLinks: transitLinks(tr.from, tr.to, tr.date, code, f.budget), car };
  });
  const firstCode = f.dests[0].code, arrive = plan.flights.find((x) => x.dir === "out");
  plan.carLinks = carRentalLinks({ city: plan.stops.find((s) => s.code === firstCode)?.city.page || plan.stops[0]?.city.page || "", country: enCountry(firstCode),
    iata: arrive?.toAirports?.[0]?.iata || "", from: arrive?.date || f.start, to: f.end, code: firstCode,
    cityBg: plan.stops.find((s) => s.code === firstCode)?.city.name || "", countryBg: countryName(firstCode) });
  plan.guided = j.guided_tours || [];
  plan.tours = plan.stops.map((s) => ({ city: s.city.name, links: tourLinks(s.city.page, s.from, s.to, f.tour, s.code, f.budget, enCountry(s.code), adults, s.city.name) }));
  plan.foodLinks = plan.stops.map((s) => ({ city: s.city.name, links: foodLinks(s.city.page, f.food.prefs, s.code, f.budget) }));
  plan.refs = j.references || [];
  syncFlightItems(plan);
  return plan;
}

// ---- Полетите в „Програма и карта“ = същите данни като в „Полети“ ----
// Полетите, които AI е вписал в дните, се заменят с първия вариант от списъка с полети (сегменти, прекачване, часове, цена).
// Ако за отсечката няма намерен полет — това се казва изрично (без измислен полет). Полет в програмата, който го няма
// в списъка, се отбелязва като непотвърден.
function flightProgramItems(fl, prev) {
  const o = fl.options?.[0];
  const day0 = parseDate(fl.date);
  const at = (date, hm) => { const m = toMins(hm); if (m == null) return null; const dd = date ? Math.round((parseDate(date) - day0) / 864e5) : 0; return m + 1440 * Math.max(0, dd || 0); };
  const fromI = fl.fromAirports[0]?.iata || fl.fromLabel || "?", toI = fl.toAirports[0]?.iata || fl.toAirports[0]?.name || "?";
  const place = `${fl.fromAirports[0]?.name || fl.fromLabel || fromI} → ${fl.toAirports[0]?.name || toI}`;
  const ll = { lat: fl.toAirports[0]?.lat, lon: fl.toAirports[0]?.lon };
  if (!o) return [{ time: prev?.time ?? (fl.dir === "back" ? 16 * 60 : 8 * 60), end: prev?.end ?? null, kind: "flight", flightStatus: "none", fl, ...ll,
    title: t("Полет {from} → {to} — не е намерен в данните", { from: fromI, to: toI }), place,
    note: t("Не е намерен конкретен проверим полет за тази дата — затова тук не е показан полет. Проверете в търсачките дали и как може да се лети."), links: fl.links.slice(0, 3) }];
  // цената идва от варианта (проверката може да я допълни по-късно) — getter, за да е винаги актуална
  const priced = (item) => Object.defineProperty(item, "priceEur", { get: () => num(o.price_eur), set: (v) => { o.price_eur = v; }, enumerable: true, configurable: true });
  const airline = (a, n) => [a, n].filter(Boolean).join(" ").trim();
  const firstLinks = [o.url && { label: o.airline || t("Авиокомпания"), url: o.url }, ...fl.links.slice(0, 2)].filter(Boolean);
  const segs = (o.segments || []).filter((sg) => sg.from_iata || sg.to_iata);
  if (segs.length > 1) {
    const out = [];
    segs.forEach((sg, i) => {
      const dep = at(sg.dep_date || fl.date, sg.dep) ?? (out.at(-1)?.end ?? 8 * 60);
      let arr = at(sg.arr_date || sg.dep_date || fl.date, sg.arr);
      if (arr != null && arr < dep) arr += 1440;
      const item = { time: dep, end: arr, kind: "flight", flightStatus: "ai", opt: o, seg: i, fl, fromAI: true, inTicket: i > 0,
        title: t("Полет {i}/{n}: {from} → {to}", { i: i + 1, n: segs.length, from: sg.from_iata || "?", to: sg.to_iata || "?" }),
        place: `${sg.from_airport || sg.from_iata || ""} → ${sg.to_airport || sg.to_iata || ""}`,
        note: [airline(sg.airline || o.airline, sg.flight_no), i === 0 ? o.notes : ""].filter(Boolean).join(" · "),
        priceText: i === 0 ? t("цена на целия билет") : t("включено в билета (отсечка 1)"), links: i === 0 ? firstLinks : [] };
      out.push(i === 0 ? priced(item) : item);
      const next = segs[i + 1];
      if (next && arr != null) {
        const nd = at(next.dep_date || next.arr_date || sg.arr_date || fl.date, next.dep);
        const ndep = nd != null && nd < arr ? nd + 1440 : nd;
        out.push({ time: arr, end: ndep, kind: "transit", inTicket: true, fromAI: true, place: sg.to_airport || sg.to_iata || "",
          title: ndep != null ? t("Прекачване в {hub} ({h} ч {m} мин)", { hub: sg.to_iata || "?", h: Math.floor((ndep - arr) / 60), m: (ndep - arr) % 60 }) : t("Прекачване в {hub}", { hub: sg.to_iata || "?" }),
          note: t("Проверете дали багажът е чекиран до крайната дестинация и дали е нужна транзитна виза.") });
      }
    });
    return out;
  }
  const dep = at(fl.date, o.dep) ?? prev?.time ?? 8 * 60;
  let arr = at(fl.date, o.arr);
  if (arr != null && arr < dep) arr += 1440;
  return [priced({ time: dep, end: arr, kind: "flight", flightStatus: "ai", opt: o, seg: 0, fl, fromAI: true, ...ll,
    title: t("Полет {from} → {to}", { from: segs[0]?.from_iata || fromI, to: segs[0]?.to_iata || toI }), place,
    note: [airline(o.airline, o.flight_no), o.notes].filter(Boolean).join(" · "), priceText: o.tier ? t("клас: {c}", { c: o.tier }) : "", links: firstLinks })];
}
function syncFlightItems(plan) {
  const byDate = new Map();
  for (const fl of plan.flights || []) if (fl.date) (byDate.get(fl.date) || byDate.set(fl.date, []).get(fl.date)).push(fl);
  for (const d of plan.days) {
    const legs = byDate.get(d.date);
    if (!legs) {
      // полет в програмата, който го няма в списъка с полети → не е потвърден
      d.items.filter((it) => it.kind === "flight").forEach((it) => { it.flightStatus = "unlisted"; it.fromAI = true; });
      continue;
    }
    const prev = d.items.filter((it) => it.kind === "flight");
    d.items = [...d.items.filter((it) => it.kind !== "flight"), ...legs.flatMap((fl, i) => flightProgramItems(fl, prev[i]))].sort((a, b) => a.time - b.time);
  }
}

// Онлайн проверка на полетите от AI: лети ли авиокомпанията по тази линия според таблиците с линии на летищата
// (Уикипедия) — за всеки сегмент на първите 3 варианта. Резултат в o.routeCheck: ok | other | unknown.
export async function checkAIFlights(plan, onStatus = () => {}) {
  const jobs = [];
  for (const fl of plan.flights || []) for (const o of (fl.options || []).slice(0, 3)) {
    const segs = (o.segments || []).filter((sg) => sg.from_iata && sg.to_iata);
    const legs = segs.length ? segs.map((sg) => ({ from: { iata: sg.from_iata }, to: { iata: sg.to_iata }, airline: sg.airline || o.airline }))
      : [{ from: { iata: fl.fromAirports[0]?.iata, lat: fl.fromAirports[0]?.lat, lon: fl.fromAirports[0]?.lon }, to: { iata: fl.toAirports[0]?.iata, lat: fl.toAirports[0]?.lat, lon: fl.toAirports[0]?.lon }, airline: o.airline }];
    jobs.push({ o, legs });
  }
  if (!jobs.length) return;
  onStatus(t("Проверка на полетите по линиите на летищата (Уикипедия)…"));
  // една по една — Wikidata/Уикипедия връщат грешки при много паралелни заявки; повтарящите се линии се помнят
  for (const { o, legs } of jobs) {
    const res = [];
    for (const lg of legs) res.push(await (async () => {
      const r = await routeCheck(lg.from, lg.to).catch(() => null);
      if (!r) return { status: "unknown", from: lg.from.iata, to: lg.to.iata };
      const hit = airlineMatch(lg.airline, r.airlines);
      return { status: hit ? "ok" : r.airlines.length ? "other" : "none", from: r.from.iata, to: r.to.iata, airline: lg.airline, airlines: r.airlines.slice(0, 6) };
    })());
    o.routeCheck = { status: res.every((x) => x.status === "ok") ? "ok" : res.some((x) => x.status === "other" || x.status === "none") ? "other" : "unknown", legs: res };
  }
}
