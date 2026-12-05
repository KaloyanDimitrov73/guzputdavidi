// Прокси за travel-planner: пази ключовете (Gemini, Groq, Cerebras, Mistral, OpenRouter, Serper.dev, Unsplash, Pixabay) като тайни на Worker-а,
// така че браузърът никога не ги вижда.
//   POST /ai      { messages, max_tokens? }  → безплатна верига от модели (AI_CHAIN), отговор във формата на OpenAI:
//                                              { choices: [{ message: { content } }], site_model, web_search }
//   POST /images  { q, hl? }                 → общ кеш (KV) → Serper.dev (Google Images) → Unsplash → Pixabay
//   POST /fuel    { codes: [ISO2…] }          → актуални цени на горивата по държави (EU Weekly Oil Bulletin през fuel-prices.eu,
//                                              извън ЕС — globalpetrolprices.com), кеш в KV

const json = (obj, status, cors, extra = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json", ...extra } });

// Добавя се към системните инструкции, когато моделът няма уеб търсене (безплатните модели).
const NO_SEARCH = `

IMPORTANT: in this request you have NO web search — ignore any instruction to search the internet. Do not invent prices, opening hours, flight numbers or links: give them only if you are sure; otherwise give a realistic estimate with "confidence": "low" and the year of your data in "price_year", or leave the field empty. The site verifies these data in open sources (Wikivoyage, OpenStreetMap, Wikidata).`;

// Ограничение по IP; ако самият лимитер даде грешка — пропускаме (fail-open), вместо да спрем сайта.
async function allowed(limiter, key) {
  if (!limiter) return true;
  try { return (await limiter.limit({ key })).success; } catch (e) { console.log("rate limiter error:", e?.message); return true; }
}

const list = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);

// Съобщението за грешка на услугата (за журнала и за отговора при пълен неуспех).
async function reason(r) {
  try { const t = await r.text(); try { const j = JSON.parse(t); const raw = j.error?.metadata?.raw; return [j.error?.message || j.message || t, raw && String(typeof raw === "string" ? raw : JSON.stringify(raw)).slice(0, 300)].filter(Boolean).join(" — "); } catch { return t; } }
  catch { return ""; }
}

// ---- Gemini (generateContent) ----
async function gemini(env, model, sys, msgs, maxTokens) {
  const search = env.GEMINI_SEARCH === "true";
  const body = {
    contents: msgs.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
    generationConfig: { maxOutputTokens: Math.min(maxTokens, Number(env.GEMINI_MAX_TOKENS) || 65536) }
  };
  const sysText = search ? sys : sys + NO_SEARCH;
  if (sysText.trim()) body.systemInstruction = { parts: [{ text: sysText }] };
  // Безплатният план няма Google Search; без търсене искаме чист JSON (по-малко поправки в браузъра).
  if (search) body.tools = [{ google_search: {} }];
  else body.generationConfig.responseMimeType = "application/json";
  // По-малко „мислене“ = по-бърз и по-евтин отговор (GEMINI_THINKING, напр. "low"). При 400 — повторно без него.
  if (env.GEMINI_THINKING) body.generationConfig.thinkingConfig = { thinkingLevel: env.GEMINI_THINKING };
  const call = () => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_KEY }, body: JSON.stringify(body)
  });
  let r = await call();
  if (!r.ok && r.status === 400 && body.generationConfig.thinkingConfig) {
    const why = await reason(r);
    if (!/thinking/i.test(why)) return { ok: false, status: 400, why };
    delete body.generationConfig.thinkingConfig;
    r = await call();
  }
  if (!r.ok) return { ok: false, status: r.status, why: await reason(r) };
  const d = await r.json();
  const c = d.candidates?.[0];
  const text = (c?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
  if (!text) return { ok: false, status: 502, why: `empty answer (${c?.finishReason || d.promptFeedback?.blockReason || "unknown"})` };
  return { ok: true, text, search };
}

// ---- OpenRouter: само безплатни (:free) модели — не харчат кредити ----
async function openrouter(env, model, sys, msgs, maxTokens, origin) {
  if (!model.endsWith(":free")) return { ok: false, status: 400, why: "only :free OpenRouter models are allowed in AI_CHAIN" };
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.OPENROUTER_KEY}`, "X-Title": "Gaz pat da vidi", "HTTP-Referer": origin },
    body: JSON.stringify({
      model, max_tokens: Math.min(maxTokens, Number(env.OR_MAX_TOKENS) || 32000),
      messages: [{ role: "system", content: sys + NO_SEARCH }, ...msgs]
    })
  });
  if (!r.ok) return { ok: false, status: r.status, why: await reason(r) };
  const d = await r.json();
  if (d.error) return { ok: false, status: Number(d.error.code) || 502, why: d.error.message || "error" };
  const text = d.choices?.[0]?.message?.content || "";
  if (!text) return { ok: false, status: 502, why: "empty answer" };
  return { ok: true, text, search: false };
}

// ---- Доставчици с OpenAI-съвместим API и безплатен план без карта ----
const OAI = {
  groq:     { url: "https://api.groq.com/openai/v1/chat/completions", key: "GROQ_KEY" },
  cerebras: { url: "https://api.cerebras.ai/v1/chat/completions",    key: "CEREBRAS_KEY" },
  mistral:  { url: "https://api.mistral.ai/v1/chat/completions",     key: "MISTRAL_KEY" }
};
const capTokens = (env, maxTokens) => Math.min(maxTokens, Number(env.FREE_MAX_TOKENS) || 8192);

async function oai(env, kind, model, sys, msgs, maxTokens) {
  const p = OAI[kind];
  const r = await fetch(p.url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env[p.key]}` },
    body: JSON.stringify({
      model, max_tokens: capTokens(env, maxTokens),
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: sys + NO_SEARCH }, ...msgs]
    })
  });
  if (!r.ok) return { ok: false, status: r.status, why: await reason(r) };
  const d = await r.json();
  const text = d.choices?.[0]?.message?.content || "";
  if (!text) return { ok: false, status: 502, why: `empty answer (${d.choices?.[0]?.finish_reason || "unknown"})` };
  return { ok: true, text, search: false };
}

// ---- Cloudflare Workers AI (binding "AI") — без ключ; на безплатния план при изчерпан дневен лимит дава грешка, не таксува ----
async function workersAI(env, model, sys, msgs, maxTokens) {
  const d = await env.AI.run(model, {
    max_tokens: capTokens(env, maxTokens),
    messages: [{ role: "system", content: sys + NO_SEARCH }, ...msgs]
  });
  // По-старите модели връщат { response }, по-новите — формата на OpenAI ({ choices }).
  const out = d?.response ?? d?.choices?.[0]?.message?.content ?? "";
  const text = typeof out === "string" ? out : JSON.stringify(out);
  if (!text) return { ok: false, status: 502, why: "empty answer" };
  return { ok: true, text, search: false };
}

async function ai(env, body, origin, cors) {
  if (!Array.isArray(body.messages) || !body.messages.length) return json({ error: "messages required" }, 400, cors);
  const msgs0 = body.messages.map((m) => ({ role: m.role, content: String(m.content ?? "") }));
  const sys = msgs0.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const msgs = msgs0.filter((m) => m.role !== "system");
  const maxTokens = Math.max(256, Number(body.max_tokens) || 32000);

  const tried = [];
  let quota = false;
  for (const entry of list(env.AI_CHAIN)) {
    const i = entry.indexOf(":");
    const kind = entry.slice(0, i), model = entry.slice(i + 1);
    let res;
    try {
      if (kind === "gemini" && env.GEMINI_KEY) res = await gemini(env, model, sys, msgs, maxTokens);
      else if (kind === "openrouter" && env.OPENROUTER_KEY) res = await openrouter(env, model, sys, msgs, maxTokens, origin);
      else if (OAI[kind] && env[OAI[kind].key]) res = await oai(env, kind, model, sys, msgs, maxTokens);
      else if (kind === "cf" && env.AI) res = await workersAI(env, model, sys, msgs, maxTokens);
      else continue;   // няма ключ/binding за този доставчик
    } catch (e) {
      // Workers AI хвърля изключение при изчерпан дневен лимит (4006) — третираме го като лимит.
      const m = String(e?.message || e);
      res = { ok: false, status: /4006|neuron|daily|limit/i.test(m) ? 429 : 502, why: m };
    }
    if (res.ok) {
      return json({ choices: [{ message: { role: "assistant", content: res.text } }], site_model: model, web_search: res.search }, 200, cors);
    }
    // 402 (OpenRouter: недостатъчни кредити) и 429 = изчерпан безплатен лимит → следващият модел, без плащане.
    if (res.status === 429 || res.status === 402) quota = true;
    tried.push(`${model}: ${res.status} ${String(res.why).replace(/\s+/g, " ").slice(0, 160)}`);
    console.log("AI chain step failed:", tried[tried.length - 1]);
  }
  const msg = tried.length ? `All free models failed — ${tried.join(" | ")}` : "No AI provider keys configured";
  return json({ error: { message: msg } }, quota ? 429 : 500, cors, quota ? { "Retry-After": "60" } : {});
}

// ---- Снимки: общ кеш (KV) → Serper.dev (Google Images, платени кредити) → Unsplash → Pixabay (безплатни) ----
// Отговорът е във формата на Serper: { images: [{ title, imageUrl, thumbnailUrl, link, source }], source, cached }.
const DAY = 86400;

async function serperImages(env, q, hl = "bg") {
  if (!env.SERPER_KEY) return null;
  const r = await fetch("https://google.serper.dev/images", {
    method: "POST",
    headers: { "X-API-KEY": env.SERPER_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ q, hl, num: 10 })
  });
  if (!r.ok) throw new Error(`serper ${r.status} ${await reason(r)}`);
  const d = await r.json();
  const images = (d.images || []).map((x) => ({ title: x.title, imageUrl: x.imageUrl, thumbnailUrl: x.thumbnailUrl, link: x.link, source: "Google Images" }));
  return { images, ttl: 30 * DAY };
}

// Unsplash: безплатно (demo: 50 заявки/час). Изисква посочване на автора и Unsplash — в заглавието и връзката.
async function unsplashImages(env, q) {
  if (!env.UNSPLASH_KEY) return null;
  const r = await fetch(`https://api.unsplash.com/search/photos?query=${encodeURIComponent(q)}&per_page=10&content_filter=high`, {
    headers: { Authorization: `Client-ID ${env.UNSPLASH_KEY}`, "Accept-Version": "v1" }
  });
  if (!r.ok) throw new Error(`unsplash ${r.status} ${await reason(r)}`);
  const d = await r.json();
  const utm = "utm_source=travel_planner&utm_medium=referral";
  const images = (d.results || []).map((p) => ({
    title: `${p.alt_description || p.description || q} — снимка: ${p.user?.name || "автор"} / Unsplash`,
    imageUrl: p.urls?.regular, thumbnailUrl: p.urls?.small, link: `${p.links?.html}?${utm}`, source: "Unsplash"
  }));
  return { images, ttl: 30 * DAY };
}

// Pixabay: безплатно (~100 заявки/мин). Адресите на снимките важат 24 ч → кешът е за 1 ден.
async function pixabayImages(env, q) {
  if (!env.PIXABAY_KEY) return null;
  const r = await fetch(`https://pixabay.com/api/?key=${encodeURIComponent(env.PIXABAY_KEY)}&q=${encodeURIComponent(q.slice(0, 100))}&image_type=photo&safesearch=true&per_page=10`);
  if (!r.ok) throw new Error(`pixabay ${r.status} ${(await r.text()).slice(0, 120)}`);
  const d = await r.json();
  const images = (d.hits || []).map((h) => ({
    title: `${h.tags} — ${h.user} / Pixabay`, imageUrl: h.webformatURL, thumbnailUrl: h.webformatURL, link: h.pageURL, source: "Pixabay"
  }));
  return { images, ttl: DAY };
}

async function images(env, q, cors, hl = "bg") {
  const key = `img:v1:${hl === "bg" ? "" : hl + ":"}${q.toLowerCase().replace(/\s+/g, " ")}`;
  try {
    const hit = env.IMG_CACHE && await env.IMG_CACHE.get(key, "json");
    if (hit) return json({ ...hit, cached: true }, 200, cors);
  } catch (e) { console.log("image cache read failed:", e?.message); }

  const tried = [];
  const SRC = { serper: serperImages, unsplash: unsplashImages, pixabay: pixabayImages };
  const order = list(env.IMG_CHAIN || "serper,unsplash,pixabay").filter((n) => SRC[n]);
  for (const name of order) {
    const fn = SRC[name];
    let res;
    try { res = await fn(env, q, hl); } catch (e) { tried.push(String(e?.message || e).replace(/\s+/g, " ").slice(0, 160)); continue; }
    if (!res) continue;                                       // няма ключ
    if (!res.images.length) { tried.push(`${name}: no results`); continue; }
    const out = { images: res.images, source: res.images[0].source };
    // Безплатният KV има 1 000 записа/ден — при превишение записът се пропуска, без грешка за потребителя.
    try { if (env.IMG_CACHE) await env.IMG_CACHE.put(key, JSON.stringify(out), { expirationTtl: res.ttl }); }
    catch (e) { console.log("image cache write failed:", e?.message); }
    return json({ ...out, cached: false }, 200, cors);
  }
  if (tried.length) console.log("image search failed:", tried.join(" | "));
  return json({ error: tried.length ? `All image sources failed — ${tried.join(" | ")}` : "No image provider keys configured" }, 502, cors);
}

// ---- Цени на горивата: ЕС + съседи — EU Weekly Oil Bulletin (през fuel-prices.eu), останалите — globalpetrolprices.com ----
const FUEL_EU = ["AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IE","IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE","UA","GB","IS","CH","NO"];
const UA = { "User-Agent": "travel-planner-proxy/1.0", Accept: "text/html" };
const GPP_NAME = { TR: "Turkey", US: "USA", RU: "Russia", KR: "South_Korea", CZ: "Czech_Republic", HK: "Hong_Kong", MO: "Macau", CI: "Ivory_Coast",
  PS: "Palestine", CD: "Democratic_Republic_of_the_Congo", CG: "Republic_of_the_Congo", MM: "Myanmar" };
const gppName = (cc) => GPP_NAME[cc] || (new Intl.DisplayNames(["en"], { type: "region" }).of(cc) || cc).replace(/\s*\(.*?\)\s*/g, "").trim().replace(/&/g, "and").replace(/\s+/g, "_");

async function kvGet(env, key) { try { return env.IMG_CACHE ? await env.IMG_CACHE.get(key, "json") : null; } catch { return null; } }
async function kvPut(env, key, val, ttl) { try { if (env.IMG_CACHE) await env.IMG_CACHE.put(key, JSON.stringify(val), { expirationTtl: ttl }); } catch (e) { console.log("fuel cache write failed:", e?.message); } }

async function fuelEU(env) {
  const hit = await kvGet(env, "fuel:eu:v1");
  if (hit) return hit;
  const r = await fetch("https://www.fuel-prices.eu/", { headers: UA });
  if (!r.ok) throw new Error(`fuel-prices.eu ${r.status}`);
  const html = await r.text();
  const cap = /<caption>[\s\S]*?<time[^>]*datetime="([^"]+)"[^>]*>([^<]*)<\/time>/i.exec(html);
  const date = cap ? cap[2].trim() || cap[1].slice(0, 10) : "";
  const tbody = html.slice(html.indexOf("<tbody", html.indexOf("<caption")));
  const out = {};
  for (const row of tbody.split(/<tr[\s>]/).slice(1)) {
    const name = /<a href="\/([^"/]+)\/">/.exec(row)?.[1];
    const vals = [...row.matchAll(/data-m="n\|([\d.]+)\|w:([A-Z]{2})"/g)];
    if (!vals.length) continue;
    const cc = vals[0][2];
    if (out[cc]) continue;
    out[cc] = { petrol: +vals[0][1] || null, diesel: vals[1] && vals[1][2] === cc ? +vals[1][1] || null : null, currency: "EUR", date,
      source: "EU Weekly Oil Bulletin (fuel-prices.eu)", url: `https://www.fuel-prices.eu/${name || ""}${name ? "/" : ""}` };
    if (row.includes("</tbody>")) break;
  }
  if (!Object.keys(out).length) throw new Error("fuel-prices.eu: table not found");
  await kvPut(env, "fuel:eu:v1", out, 6 * 3600);
  return out;
}

// Една страница на globalpetrolprices.com (gasoline | diesel | lpg) → { currency, local, usd, date } или null.
// Формулировките се различават: „The current gasoline price … and was updated on …“, „The current price of diesel fuel … based on
// the latest update from …“, „The current LPG price …. The update was made on …“ — регулярният израз приема и трите.
async function gppPage(name, kind) {
  const r = await fetch(`https://www.globalpetrolprices.com/${encodeURIComponent(name)}/${kind}_prices/`, { headers: UA });
  if (!r.ok) return null;
  const text = (await r.text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const m = new RegExp(`The current (?:${kind} price|price of ${kind}(?: fuel)?) in [^.]*? is ([A-Z]{3}) ([\\d.,]+) per liter or USD ([\\d.,]+) per liter(?: and was updated on ([\\w-]+)|\\. The update was made on ([\\w-]+)| based on the latest update from ([\\w-]+))?`, "i").exec(text);
  return m ? { currency: m[1], local: +m[2].replace(/,/g, ""), usd: +m[3].replace(/,/g, ""), date: m[4] || m[5] || m[6] || "" } : null;
}

// LPG (автогаз) за всяка държава, вкл. ЕС — само от globalpetrolprices.com (EU Weekly Oil Bulletin през fuel-prices.eu няма LPG).
async function fuelLPG(env, cc) {
  const key = `fuel:gpp:lpg:v1:${cc}`;
  const hit = await kvGet(env, key);
  if (hit) return hit.none ? null : hit;
  const name = gppName(cc);
  if (!name || /^unknown|^[A-Z]{2}$/i.test(name)) return null;
  const p = await gppPage(name, "lpg");
  const out = p ? { lpgLocal: p.local, lpgUsd: p.usd, lpgCurrency: p.currency, lpgDate: p.date, lpgSource: "GlobalPetrolPrices.com",
    lpgUrl: `https://www.globalpetrolprices.com/${name}/lpg_prices/` } : null;
  await kvPut(env, key, out || { none: true }, 86400);
  return out;
}

async function fuelGPP(env, cc) {
  const key = `fuel:gpp:v2:${cc}`;
  const hit = await kvGet(env, key);
  if (hit) return hit;
  const name = gppName(cc);
  if (!name || /^unknown|^[A-Z]{2}$/i.test(name)) return null;
  const [g, d] = await Promise.all([gppPage(name, "gasoline"), gppPage(name, "diesel")]);
  if (!g && !d) return null;
  const out = { petrol: null, diesel: null, currency: (g || d).currency, petrolLocal: g?.local ?? null, dieselLocal: d?.local ?? null,
    petrolUsd: g?.usd ?? null, dieselUsd: d?.usd ?? null, date: (g || d).date, source: "GlobalPetrolPrices.com",
    url: `https://www.globalpetrolprices.com/${name}/gasoline_prices/` };
  await kvPut(env, key, out, 86400);
  return out;
}

async function fuel(env, body, cors) {
  const codes = [...new Set((Array.isArray(body.codes) ? body.codes : []).map((c) => String(c).toUpperCase()))].filter((c) => /^[A-Z]{2}$/.test(c)).slice(0, 12);
  if (!codes.length) return json({ error: "codes required" }, 400, cors);
  const types = Array.isArray(body.types) ? body.types.map(String) : [];
  const wantLPG = types.includes("lpg");
  const prices = {}, missing = [];
  let eu = null;
  if (codes.some((c) => FUEL_EU.includes(c))) { try { eu = await fuelEU(env); } catch (e) { console.log("fuel EU failed:", e?.message); } }
  await Promise.all(codes.map(async (cc) => {
    try {
      let [p, lpg] = await Promise.all([
        FUEL_EU.includes(cc) && eu?.[cc] ? eu[cc] : fuelGPP(env, cc),
        wantLPG ? fuelLPG(env, cc).catch(() => null) : null
      ]);
      if (lpg) p = { ...(p || { source: lpg.lpgSource, url: lpg.lpgUrl, date: lpg.lpgDate }), ...lpg };
      if (p) prices[cc] = { petrol: null, diesel: null, currency: "EUR", petrolLocal: null, dieselLocal: null, petrolUsd: null, dieselUsd: null, ...p };
      else missing.push(cc);
    } catch (e) { console.log("fuel", cc, e?.message); missing.push(cc); }
  }));
  return json({ prices, missing }, 200, cors, { "Cache-Control": "public, max-age=3600" });
}

export default {
  async fetch(req, env) {
    const origins = list(env.ALLOWED_ORIGINS);
    const origin = req.headers.get("Origin") || "";
    const ok = origins.includes(origin);
    const cors = {
      "Access-Control-Allow-Origin": ok ? origin : origins[0] || "",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin"
    };

    if (req.method === "OPTIONS") return new Response(null, { status: ok ? 204 : 403, headers: cors });
    if (!ok) return json({ error: "origin not allowed" }, 403, cors);
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405, cors);

    const path = new URL(req.url).pathname;
    const ip = req.headers.get("CF-Connecting-IP") || "unknown";
    let body;
    try { body = await req.json(); } catch { return json({ error: "invalid JSON" }, 400, cors); }

    if (path === "/ai") {
      if (!(await allowed(env.AI_LIMITER, ip)))
        return json({ error: { message: "too many AI requests from this IP" } }, 429, cors, { "Retry-After": "60" });
      return ai(env, body, origin, cors);
    }

    if (path === "/images") {
      if (!(await allowed(env.IMG_LIMITER, ip)))
        return json({ error: "too many image requests" }, 429, cors);
      const q = String(body.q || "").trim().slice(0, 200);
      if (!q) return json({ error: "q required" }, 400, cors);
      const hl = /^[a-z]{2}$/.test(String(body.hl || "")) ? body.hl : "bg";
      return images(env, q, cors, hl);
    }

    if (path === "/fuel") {
      if (!(await allowed(env.IMG_LIMITER, ip)))
        return json({ error: "too many requests" }, 429, cors);
      return fuel(env, body, cors);
    }

    return json({ error: "not found" }, 404, cors);
  }
};
