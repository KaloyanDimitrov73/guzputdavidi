import { fetchJSON, politeNominatim, enc, FX, INFL, haversineKm, isoDate, parseDate, addDays, PROXY, toEUR, countryName } from "./util.js?v=2026-12-11";
import { t, LANG } from "./i18n.js?v=2026-12-11";

export const SCHENGEN = ["AT","BE","BG","HR","CZ","DK","EE","FI","FR","DE","GR","HU","IS","IT","LV","LI","LT","LU","MT","NL","NO","PL","PT","RO","SK","SI","ES","SE","CH"];
export const EU_EEA_CH = ["AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IE","IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE","IS","LI","NO","CH"];

// ---------- exchange rates ----------
export async function loadFX() {
  if (FX.rates) return FX;
  const d = await fetchJSON("https://open.er-api.com/v6/latest/EUR");
  FX.rates = d.rates;
  FX.date = d.time_last_update_utc;
  return FX;
}

// ---------- visa (Passport Index open dataset, fetched live) ----------
const PI_URL = "https://raw.githubusercontent.com/ilyankou/passport-index-dataset/master/passport-index-tidy-iso2.csv";
let piMap = null, piUpdated = null;
async function loadPassportIndex() {
  if (piMap) return;
  const csv = await fetchJSON(PI_URL, { text: true });
  piMap = new Map();
  for (const line of csv.split("\n").slice(1)) {
    const [p, d, r] = line.split(",");
    if (p && d) piMap.set(`${p}-${d}`, (r || "").trim());
  }
  try {
    const c = await fetchJSON("https://api.github.com/repos/ilyankou/passport-index-dataset/commits?path=passport-index-tidy-iso2.csv&per_page=1");
    piUpdated = c[0]?.commit?.committer?.date?.slice(0, 10) || null;
  } catch { /* rate-limited: date unknown */ }
}

// ---- machine translation of short texts (MyMemory, free, no key): English → language of the site ----
export async function toLang(texts) {
  if (LANG === "en") return texts;
  return Promise.all(texts.map(async (x) => {
    if (!x || x.length > 480 || ((LANG === "bg" || LANG === "ru") && /[а-я]/i.test(x))) return x;
    try {
      const d = await fetchJSON(`https://api.mymemory.translated.net/get?q=${enc(x)}&langpair=en|${LANG}`, { timeout: 10000 });
      const out = d.responseData?.translatedText;
      return d.responseStatus === 200 && out && !/MYMEMORY WARNING|QUOTA/i.test(out) ? out : x;
    } catch { return x; }
  }));
}
export const toBg = toLang;   // старо име

// ---- visa: 1) Wikipedia "Visa requirements for X citizens" (+ the official sources it cites), 2) Passport Index as fallback ----
const enRegion = new Intl.DisplayNames(["en"], { type: "region" });
async function demonym(code) {
  const rows = await sparql(`SELECT ?d WHERE { ?c wdt:P297 "${code}"; wdt:P1549 ?d FILTER(lang(?d)="en") }`);
  return rows.map((r) => r.d);
}

function wikiPlain(s) {
  let t = String(s || "").replace(/<ref[^>]*\/>|<ref[^>]*>[\s\S]*?<\/ref>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
  for (let i = 0; i < 6 && /\{\{/.test(t); i++) {
    t = t.replace(/\{\{([^{}]*)\}\}/g, (_, body) => {
      const parts = body.split("|").map((x) => x.trim());
      const named = parts.find((p) => /^name=/.test(p));
      if (/^flag/i.test(parts[0])) return named ? named.slice(5) : parts[1] || "";
      if (/^(sort|sortname|nts)$/i.test(parts[0])) return parts.at(-1);
      const pos = parts.slice(1).filter((p) => !/^\w+=/.test(p));
      return pos.at(-1) || "";
    });
  }
  return t.replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, "$1").replace(/\[\[|\]\]/g, "").replace(/\[https?:\/\/\S+\s([^\]]+)\]/g, "$1").replace(/'''?/g, "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim();
}

const VISA_RULES = [
  [/admission refused|entry ban|not allowed/i, "ВХОДЪТ Е ЗАБРАНЕН за притежатели на този паспорт.", "bad"],
  [/freedom of movement/i, "Свобода на движение — НЕ е необходима виза. Достатъчна е валидна лична карта или паспорт.", "ok"],
  [/electronic travel auth|\beta\b|eta-il|k-eta|esta|nzeta|\betias\b/i, "ЕЛЕКТРОННО РАЗРЕШЕНИЕ ЗА ПЪТУВАНЕ (ETA) — подава се онлайн ПРЕДИ пътуването.", "warn"],
  [/e-?visa|electronic visa|online visa/i, "ЕЛЕКТРОННА ВИЗА (e-Visa) — кандидатства се онлайн ПРЕДИ пътуването.", "warn"],
  [/visa on arrival/i, "ВИЗА ПРИ ПРИСТИГАНЕ — издава се на границата/летището (обикновено срещу такса).", "warn"],
  [/visa not required|visa[- ]free|visa exempt/i, "БЕЗ ВИЗА.", "ok"],
  [/visa required|tourist card|permit required/i, "НЕОБХОДИМА Е ВИЗА — кандидатства се в посолство/консулство преди пътуването.", "bad"]
];

async function wikiVisa(passport, dest) {
  const dems = await demonym(passport);
  for (const dem of dems.slice(0, 3)) {
    const title = `Visa requirements for ${dem} citizens`;
    const d = await fetchJSON(`https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content|timestamp&rvslots=main&redirects=1&titles=${enc(title)}&format=json&formatversion=2&origin=*`);
    const page = d.query?.pages?.[0];
    const rev = page?.revisions?.[0];
    if (!rev) continue;
    const text = rev.slots.main.content;
    const names = [enRegion.of(dest), ...(dest === "CN" ? ["People's Republic of China", "China"] : []), ...(dest === "US" ? ["United States"] : []), ...(dest === "GB" ? ["United Kingdom"] : [])];
    const rows = text.split(/\n\|-[^\n]*/);
    const row = rows.find((r) => new RegExp(`destination=${dest}\\b`).test(r) && /\{\{\s*flag/i.test(r))
      || rows.find((r) => names.some((n) => new RegExp(`\\{\\{\\s*flag(?:icon|country)?\\s*\\|\\s*${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[|}]`, "i").test(r)));
    if (!row) continue;
    const sources = [...new Set([...row.matchAll(/url\s*=\s*(https?:\/\/[^\s|}]+)/gi)].map((m) => m[1]))].filter((u) => !/timatic|iatatravelcentre/i.test(u));
    const cells = row.replace(/<ref[^>]*\/>|<ref[^>]*>[\s\S]*?<\/ref>/gi, "").split(/\n\s*\||\|\|/).map((c) => c.trim()).filter((c, i) => i > 0 || c);
    const flagIdx = cells.findIndex((c) => /\{\{\s*flag/i.test(c));
    const [reqRaw, stayRaw, notesRaw] = cells.slice(flagIdx + 1);
    const req = wikiPlain(reqRaw), stay = wikiPlain(stayRaw);
    const notes = (notesRaw || "").split(/\n\s*\*+/).map(wikiPlain).map((s) => s.replace(/^\*+\s*/, "")).filter((s) => s.length > 2);
    return { req, stay, notes, sources, page: `https://en.wikipedia.org/wiki/${enc(page.title.replace(/ /g, "_"))}`, updated: rev.timestamp.slice(0, 10) };
  }
  return null;
}

export async function visaFor(passport, dest) {
  const notes = [];
  let status, level, source = "rules", sources = [], page = null, updated = null, original = "";
  if (passport === dest) return { status: t("Гражданин сте на тази държава — не е необходима виза."), level: "ok", notes, updated: null, source };
  let wiki = null;
  try { wiki = await wikiVisa(passport, dest); } catch { /* fall back */ }
  if (wiki) {
    const rule = VISA_RULES.find(([re]) => re.test(wiki.req));
    if (rule) {
      source = "wikipedia"; [, status, level] = rule; status = t(status);
      const days = /(\d+)\s*(days|day|months|month)/i.exec(wiki.stay);
      if (days && level !== "bad") status += " " + (/month/i.test(days[2]) ? t("Престой до {n} месеца.", { n: days[1] }) : t("Престой до {n} дни.", { n: days[1] }));
      original = [wiki.req, wiki.stay].filter(Boolean).join(" · ");
      notes.push(...await toLang(wiki.notes.slice(0, 6)));
      sources = wiki.sources.slice(0, 6); page = wiki.page; updated = wiki.updated;
    }
  }
  if (source !== "wikipedia" && EU_EEA_CH.includes(passport) && EU_EEA_CH.includes(dest)) {
    status = t("Свобода на движение в ЕС/ЕИП/Швейцария — НЕ е необходима виза. Достатъчна е валидна лична карта или паспорт.");
    level = "ok";
  } else if (source !== "wikipedia") {
    source = "passportindex";
    await loadPassportIndex();
    updated = piUpdated;
    const raw = piMap.get(`${passport}-${dest}`) || "";
    if (/^\d+$/.test(raw)) { status = t("БЕЗ ВИЗА — престой до {n} дни.", { n: raw }); level = "ok"; }
    else if (raw === "visa free") { status = t("БЕЗ ВИЗА."); level = "ok"; }
    else if (raw === "visa on arrival") { status = t("ВИЗА ПРИ ПРИСТИГАНЕ — издава се на границата/летището (обикновено срещу такса)."); level = "warn"; }
    else if (raw === "e-visa") { status = t("ЕЛЕКТРОННА ВИЗА (e-Visa) — кандидатства се онлайн ПРЕДИ пътуването."); level = "warn"; }
    else if (raw === "eta") { status = t("ЕЛЕКТРОННО РАЗРЕШЕНИЕ ЗА ПЪТУВАНЕ (ETA) — подава се онлайн ПРЕДИ пътуването."); level = "warn"; }
    else if (raw === "visa required") { status = t("НЕОБХОДИМА Е ВИЗА — кандидатства се в посолство/консулство преди пътуването."); level = "bad"; }
    else if (raw === "no admission") { status = t("ВХОДЪТ Е ЗАБРАНЕН за притежатели на този паспорт."); level = "bad"; }
    else { status = t("Няма данни в източника за тази двойка държави."); level = "warn"; }
  }
  if (SCHENGEN.includes(dest) && !EU_EEA_CH.includes(passport)) {
    notes.push(t("Шенгенско правило: най-много 90 дни престой във всеки 180-дневен период."));
    notes.push(t("Входно-изходна система (EES): при първото влизане в Шенген се снемат пръстови отпечатъци и снимка."));
    if (level === "ok") notes.push(t("ETIAS: предстоящо електронно разрешение (≈ 20 €) за безвизовите граждани — проверете дали вече е въведено към датата на пътуване."));
  }
  if (dest === "GB" && !["GB", "IE"].includes(passport) && level === "ok") notes.push(t("Великобритания: безвизовите посетители (вкл. гражданите на ЕС) трябва да имат UK ETA, одобрено преди пътуването."));
  if (dest === "US" && level === "ok") notes.push(t("САЩ: по програмата за безвизово пътуване е задължително одобрено ESTA поне 72 ч преди полета."));
  notes.push(t("Паспортът обикновено трябва да е валиден поне 3–6 месеца след датата на връщане."));
  return { status, level, notes, updated, source, sources, page, original, mfa: mfaLinks(passport, dest) };
}

// Foreign-ministry pages: the traveller's own ministry (Bulgarian MFA when the passport is BG) and the destination's visa portal.
function mfaLinks(passport, dest) {
  const slug = enRegion.of(dest).toLowerCase().replace(/&/g, "and").replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
  const out = [];
  if (passport === "BG") {
    out.push({ label: t("МВнР: посолство и консулска информация за {country}", { country: countryName(dest) }), url: `https://www.mfa.bg/embassies/${slug}` });
    out.push({ label: t("МВнР: Пътувания в чужбина (предупреждения)"), url: "https://www.mfa.bg/bg/situation-centre/travel" });
  } else {
    out.push({ label: t("Министерство на външните работи на вашата държава (търсене)"), url: `https://www.google.com/search?hl=${LANG}&q=${enc(`ministry of foreign affairs ${enRegion.of(passport)} travel advice ${enRegion.of(dest)}`)}` });
  }
  out.push({ label: t("Официален визов портал на {country} (търсене)", { country: countryName(dest) }), url: `https://www.google.com/search?hl=${LANG}&q=${enc(`${enRegion.of(dest)} ministry of foreign affairs visa ${enRegion.of(passport)} citizens official`)}` });
  return out;
}

// ---- embassy of the passport country in the destination (Wikidata) ----
export async function embassy(passport, dest) {
  const rows = await sparql(`SELECT ?e ?eLabel ?site ?phone ?mail ?addr ?coord WHERE {
    ?e wdt:P31/wdt:P279* wd:Q3917681; wdt:P137 ?op; wdt:P17 ?c. ?op wdt:P297 "${passport}". ?c wdt:P297 "${dest}".
    OPTIONAL { ?e wdt:P856 ?site } OPTIONAL { ?e wdt:P1329 ?phone } OPTIONAL { ?e wdt:P968 ?mail } OPTIONAL { ?e wdt:P6375 ?addr } OPTIONAL { ?e wdt:P625 ?coord }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "${LANG},en". } } LIMIT 3`);
  return rows.filter((r) => !/holy see|vatican|unesco|nato|european union/i.test(r.eLabel)).map((r) => {
    const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(r.coord || "");
    return { name: r.eLabel, site: r.site || "", phone: r.phone || "", mail: (r.mail || "").replace(/^mailto:/, ""), address: r.addr || "", lat: m ? +m[2] : null, lon: m ? +m[1] : null };
  })[0] || null;
}

// ---- national airlines of a country (official websites, Wikidata) ----
export async function nationalAirlines(qid) {
  if (!/^Q\d+$/.test(qid || "")) return [];
  const rows = await sparql(`SELECT ?a ?aLabel ?site ?links ?iata ?low WHERE {
    ?a wdt:P31/wdt:P279* wd:Q46970; wdt:P17 wd:${qid}; wikibase:sitelinks ?links.
    FILTER NOT EXISTS { ?a wdt:P576 ?end }
    ?a wdt:P856 ?site. OPTIONAL { ?a wdt:P229 ?iata } BIND(EXISTS { ?a wdt:P31 wd:Q1420754 } AS ?low)
    SERVICE wikibase:label { bd:serviceParam wikibase:language "${LANG},en". } } ORDER BY DESC(?links) LIMIT 12`);
  const seen = new Set();
  return rows.filter((r) => !seen.has(r.a) && seen.add(r.a)).slice(0, 8)
    .map((r) => ({ name: r.aLabel, url: r.site, iata: r.iata || "", lowCost: r.low === "true", national: true }));
}

// ---- inflation (World Bank, consumer prices, annual %) ----
export async function loadInflation(codes) {
  const todo = codes.filter((c) => !INFL[c]);
  if (!todo.length) return;
  const d = await fetchJSON(`https://api.worldbank.org/v2/country/${todo.join(";")}/indicator/FP.CPI.TOTL.ZG?format=json&mrv=15&per_page=500`);
  for (const r of d[1] || []) {
    if (r.value == null) continue;
    const code = r.country.id;
    (INFL[code] ||= {})[+r.date] = r.value;
  }
}

// ---- sights: popularity + official website + image from Wikidata ----
export async function sightFacts(qids) {
  if (!qids.length) return {};
  const rows = await sparql(`SELECT ?c ?links (SAMPLE(?s) AS ?site) (SAMPLE(?img) AS ?image) WHERE { VALUES ?c { ${qids.map((q) => "wd:" + q).join(" ")} }
    ?c wikibase:sitelinks ?links. OPTIONAL { ?c wdt:P856 ?s } OPTIONAL { ?c wdt:P18 ?img } } GROUP BY ?c ?links`);
  return Object.fromEntries(rows.map((r) => [r.c.split("/").pop(), { links: +r.links, site: r.site || "", image: r.image ? decodeURIComponent(r.image.split("/").pop()) : "" }]));
}

// ---------- Wikidata ----------
async function sparql(query) {
  const url = `https://query.wikidata.org/sparql?format=json&query=${enc(query)}`;
  const d = await fetchJSON(url, { timeout: 30000 });
  return d.results.bindings.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value])));
}

// Wikidata lists overseas currencies too (France: EUR + XPF, Netherlands: EUR + USD) — the main one goes first.
const MAIN_CUR = { FR: "EUR", NL: "EUR", PT: "EUR", ES: "EUR", GB: "GBP", US: "USD", DK: "DKK", NO: "NOK", NZ: "NZD", AU: "AUD", CN: "CNY", MA: "MAD" };
function mainCurrencyFirst(code, list) {
  const main = MAIN_CUR[code] || (EU_EEA_CH.includes(code) && list.includes("EUR") ? "EUR" : null);
  return main && list.includes(main) ? [main, ...list.filter((c) => c !== main)] : list;
}

export async function countryInfo(code) {
  const rows = await sparql(`SELECT ?c ?capLabel ?capital (GROUP_CONCAT(DISTINCT ?cur;separator=",") AS ?curs)
    (GROUP_CONCAT(DISTINCT ?langL;separator=", ") AS ?langs) (GROUP_CONCAT(DISTINCT ?plugL;separator=", ") AS ?plugs)
    (GROUP_CONCAT(DISTINCT ?em;separator=", ") AS ?emerg) (SAMPLE(?driveL) AS ?drive) (SAMPLE(?pop) AS ?population) WHERE {
    ?c wdt:P297 "${code}".
    OPTIONAL { ?c wdt:P36 ?capital. OPTIONAL { ?capital rdfs:label ?capL1 FILTER(lang(?capL1)="${LANG}") } OPTIONAL { ?capital rdfs:label ?capL2 FILTER(lang(?capL2)="en") } BIND(COALESCE(?capL1, ?capL2) AS ?capLabel) }
    OPTIONAL { ?c wdt:P38 ?cu. ?cu wdt:P498 ?cur. FILTER NOT EXISTS { ?cu wdt:P582 ?e } }
    OPTIONAL { ?c wdt:P37 ?l. OPTIONAL { ?l rdfs:label ?lbg FILTER(lang(?lbg)="${LANG}") } OPTIONAL { ?l rdfs:label ?len FILTER(lang(?len)="en") } BIND(COALESCE(?lbg, ?len) AS ?langL) }
    OPTIONAL { ?c wdt:P2853 ?pl. ?pl rdfs:label ?plugL FILTER(lang(?plugL)="${LANG}" || lang(?plugL)="en") }
    OPTIONAL { ?c wdt:P2852 ?e2. ?e2 wdt:P1329 ?em. }
    OPTIONAL { ?c wdt:P1622 ?d. OPTIONAL { ?d rdfs:label ?dl1 FILTER(lang(?dl1)="${LANG}") } OPTIONAL { ?d rdfs:label ?dl2 FILTER(lang(?dl2)="en") } BIND(COALESCE(?dl1, ?dl2) AS ?driveL) }
    OPTIONAL { ?c wdt:P1082 ?pop. }
  } GROUP BY ?c ?capLabel ?capital LIMIT 1`);
  const r = rows[0] || {};
  return {
    qid: (r.c || "").split("/").pop(), capital: r.capLabel || "", capitalQ: (r.capital || "").split("/").pop(),
    currencies: mainCurrencyFirst(code, (r.curs || "").split(",").filter(Boolean)), languages: r.langs || "", plugs: [...new Set((r.plugs || "").split(", "))].join(", "),
    emergency: r.emerg || "112", drive: r.drive || ""
  };
}

// City names in the site language (fallback English) + local-language names (needed by Baidu, Naver, Yandex…).
// Returns { [qid]: { name, local } }.
export async function cityLabels(qids, lang) {
  if (!qids.length) return {};
  const rows = await sparql(`SELECT ?c ?nm ?en ?loc WHERE { VALUES ?c { ${qids.map((q) => "wd:" + q).join(" ")} }
    OPTIONAL { ?c rdfs:label ?nm FILTER(lang(?nm)="${LANG}") } OPTIONAL { ?c rdfs:label ?en FILTER(lang(?en)="en") }
    ${lang ? `OPTIONAL { ?c rdfs:label ?loc FILTER(lang(?loc)="${lang}") }` : ""} }`);
  return Object.fromEntries(rows.map((r) => [r.c.split("/").pop(), { name: r.nm || r.en || "", local: r.loc || "" }]));
}

export async function cityPopularity(qids) {
  if (!qids.length) return {};
  const rows = await sparql(`SELECT ?c ?links WHERE { VALUES ?c { ${qids.map((q) => "wd:" + q).join(" ")} } ?c wikibase:sitelinks ?links. }`);
  return Object.fromEntries(rows.map((r) => [r.c.split("/").pop(), +r.links]));
}

export async function airportsNear(lat, lon, radiusKm = 90) {
  const rows = await sparql(`SELECT ?a ?aLabel ?iata ?coord ?dist ?article ?enLabel WHERE {
    SERVICE wikibase:around { ?a wdt:P625 ?coord. bd:serviceParam wikibase:center "Point(${lon} ${lat})"^^geo:wktLiteral.
      bd:serviceParam wikibase:radius "${radiusKm}". bd:serviceParam wikibase:distance ?dist. }
    ?a wdt:P238 ?iata. ?a wdt:P31/wdt:P279* wd:Q1248784.
    FILTER NOT EXISTS { ?a wdt:P5817 wd:Q11639308 }
    ?article schema:about ?a; schema:isPartOf <https://en.wikipedia.org/>.
    OPTIONAL { ?a rdfs:label ?enLabel FILTER(lang(?enLabel)="en") }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "${LANG},en". } } ORDER BY ?dist LIMIT 15`);
  // closed airports (e.g. Beijing Nanyuan) + passenger numbers, in a second small query (much faster than inside the geo search)
  let closed = new Set(), pax = {};
  try {
    const ids = [...new Set(rows.map((r) => r.a.split("/").pop()))];
    if (ids.length) {
      const info = await sparql(`SELECT ?a (MAX(?p) AS ?pax) (SAMPLE(?x) AS ?end) WHERE { VALUES ?a { ${ids.map((q) => "wd:" + q).join(" ")} }
        OPTIONAL { ?a wdt:P3872 ?p } OPTIONAL { { ?a wdt:P576 ?x } UNION { ?a wdt:P3999 ?x } } } GROUP BY ?a`);
      for (const r of info) { if (r.end) closed.add(r.a); pax[r.a] = +r.pax || 0; }
    }
  } catch { /* keep all, distance order */ }
  const seen = new Set();
  const list = rows.filter((r) => !closed.has(r.a) && !seen.has(r.iata) && seen.add(r.iata)).map((r) => {
    const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(r.coord);
    return { iata: r.iata, name: r.aLabel, enName: r.enLabel || "", wiki: decodeURIComponent(r.article.split("/wiki/")[1]), lat: +m[2], lon: +m[1], dist: +r.dist, pax: pax[r.a] || 0 };
  });
  // commercial airports (≥ 300 000 passengers/year) first, busiest first — e.g. Lyon-Saint-Exupéry before the small Lyon-Bron, CDG before Le Bourget
  const big = (a) => a.pax >= 300000;
  return list.sort((a, b) => (big(b) - big(a)) || (big(a) ? b.pax - a.pax : a.dist - b.dist));
}

// ---- airport route tables: English Wikipedia "Airlines and destinations" (cached per airport) ----
const routeCache = new Map();
function airportRoutes(wiki) {
  if (!routeCache.has(wiki)) routeCache.set(wiki, (async () => {
    const d = await fetchJSON(`https://en.wikipedia.org/w/api.php?action=parse&page=${enc(wiki)}&prop=wikitext&format=json&formatversion=2&redirects=1&origin=*`);
    const text = d.parse?.wikitext || "";
    const i = text.search(/==\s*Airlines and destinations\s*==/i);
    if (i < 0) return [];
    const end = text.slice(i + 10).search(/\n==[^=]/);
    let sec = text.slice(i, end > 0 ? i + 10 + end : i + 80000);
    const cargo = sec.search(/===\s*Cargo\s*===/i);
    if (cargo > 0) sec = sec.slice(0, cargo);
    const out = [];
    for (const row of sec.split(/\n\|-|\n<!--\s*-->/)) {
      const links = [...row.matchAll(/\[\[([^|\]]+)(?:\|([^\]]+))?\]\]/g)];
      if (links.length < 2) continue;
      out.push({ airline: links[0][1], dests: links.slice(1).map((l) => `${l[1]} ${l[2] || ""}`.toLowerCase()), seasonal: /seasonal/i.test(row) });
    }
    return out;
  })().catch((e) => { routeCache.delete(wiki); throw e; }));
  return routeCache.get(wiki);
}
const routeKeys = (city, airports) => [city, ...airports.flatMap((a) => [a.enName, a.iata, a.wiki?.replace(/_/g, " ")])]
  .filter(Boolean).map((k) => k.toLowerCase().replace(/ (international )?airport$/, "")).filter((k) => k.length > 2);
function matchRoutes(routes, keys, excl) {
  const found = new Map();
  for (const r of routes) if (r.dests.some((dd) => keys.some((k) => dd.includes(k)) && !(excl && dd.includes(excl)))) found.set(r.airline, { wiki: r.airline, seasonal: r.seasonal });
  return found;
}
async function resolveAirlines(found) {
  if (!found.size) return [];
  const titles = [...found.keys()];
  const rows = await sparql(`SELECT ?title ?a ?aLabel ?site ?lowcost WHERE {
    VALUES ?title { ${titles.map((t) => `"${t.replace(/"/g, '\\"')}"@en`).join(" ")} }
    ?article schema:name ?title; schema:isPartOf <https://en.wikipedia.org/>; schema:about ?a.
    OPTIONAL { ?a wdt:P856 ?site. }
    BIND(EXISTS { ?a wdt:P31 wd:Q1420754 } AS ?lowcost)
    SERVICE wikibase:label { bd:serviceParam wikibase:language "${LANG},en". } }`).catch(() => []);
  const byTitle = new Map();
  for (const r of rows) if (!byTitle.has(r.title)) byTitle.set(r.title, r);
  return titles.map((t) => {
    const r = byTitle.get(t) || {};
    return { name: r.aLabel && !/^Q\d+$/.test(r.aLabel) ? r.aLabel : t, wiki: t, url: r.site || `https://en.wikipedia.org/wiki/${enc(t)}`, lowCost: r.lowcost === "true", seasonal: found.get(t).seasonal };
  });
}

// Airlines flying origin airport → destination (direct).
export async function airlinesOnRoute(originAirport, destAirports, destCity) {
  const routes = await airportRoutes(originAirport.wiki);
  return resolveAirlines(matchRoutes(routes, routeKeys(destCity, destAirports)));
}

// Проверка на един полет (напр. предложен от AI) по онлайн данни: кои авиокомпании летят директно летище → летище
// според таблиците „Airlines and destinations“ в английската Уикипедия. from/to: { iata, lat?, lon? }.
// → { from, to, airlines: [...] } или null, ако летищата не могат да се определят / страницата не може да се прочете.
async function airportByIata(iata) {
  if (!/^[A-Z]{3}$/.test(iata || "")) return null;
  const rows = await sparql(`SELECT ?coord WHERE { ?a wdt:P238 "${iata}"; wdt:P625 ?coord } LIMIT 1`);
  const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(rows[0]?.coord || "");
  return m ? { iata, lat: +m[2], lon: +m[1] } : null;
}
const routeMemo = new Map();   // една проверка на линия за сесията (Wikidata ограничава много паралелни заявки)
export function routeCheck(from, to) {
  const k = `${from?.iata || from?.lat}|${to?.iata || to?.lat}`;
  if (!routeMemo.has(k)) routeMemo.set(k, routeCheckRaw(from, to).catch((e) => { routeMemo.delete(k); throw e; }));
  return routeMemo.get(k);
}
async function routeCheckRaw(from, to) {
  const locate = async (p) => (p?.lat != null && isFinite(p.lat) && p?.lon != null ? p : await airportByIata(p?.iata).catch(() => null));
  const [fp, tp] = await Promise.all([locate(from), locate(to)]);
  if (!fp || !tp) return null;
  const [fa, ta] = await Promise.all([airportsNear(fp.lat, fp.lon, 60), airportsNear(tp.lat, tp.lon, 60)]);
  const a = fa.find((x) => x.iata === from?.iata) || (from?.iata ? null : fa[0]);
  const dest = ta.filter((x) => x.iata === to?.iata);
  const dests = dest.length ? dest : to?.iata ? [] : ta.slice(0, 1);
  if (!a || !dests.length) return null;
  const routes = await airportRoutes(a.wiki);
  if (!routes.length) return null;   // няма таблица с линии → не може да се провери
  return { from: a, to: dests[0], airlines: await resolveAirlines(matchRoutes(routes, routeKeys("", dests))) };
}
// Дали името на авиокомпанията (от AI) съвпада с някоя от списъка (имената се сравняват без „Airlines“, „Air“ и т.н.).
const airKey = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/\b(airlines?|airways|air ?lines|aviation|group|international|s\.?a\.?|ag|plc|jsc)\b/g, " ").replace(/[^a-z0-9а-яё]+/g, " ").trim();
export function airlineMatch(name, list) {
  const k = airKey(name);
  if (!k) return null;
  return (list || []).find((a) => [a.name, a.wiki].some((n) => { const m = airKey(n); return m && (m === k || m.startsWith(k + " ") || k.startsWith(m + " ") || m.replace(/ /g, "") === k.replace(/ /g, "")); })) || null;
}

// Other airports of the same city, so that e.g. Pegasus (Istanbul–Sabiha) is not listed for Istanbul Airport.
const HUB_EXCL = { IST: "sabiha", WAW: "modlin", PEK: "daxing", PVG: "hongqiao", DXB: "maktoum", BKK: "mueang", ICN: "gimpo", LHR: "gatwick", CDG: "orly", JFK: "newark", MAD: "", DOH: "", FRA: "hahn" };
// Major transfer hubs (IATA, city key as used in Wikipedia route tables, Wikipedia title, coordinates).
const HUBS = [
  ["IST", "istanbul", "Istanbul Airport", 41.26, 28.74], ["SAW", "sabiha", "Sabiha Gökçen International Airport", 40.9, 29.31],
  ["DOH", "doha", "Hamad International Airport", 25.27, 51.61], ["DXB", "dubai", "Dubai International Airport", 25.25, 55.36],
  ["AUH", "abu dhabi", "Zayed International Airport", 24.43, 54.65], ["FRA", "frankfurt", "Frankfurt Airport", 50.04, 8.56],
  ["MUC", "munich", "Munich Airport", 48.35, 11.79], ["VIE", "vienna", "Vienna International Airport", 48.11, 16.57],
  ["WAW", "warsaw", "Warsaw Chopin Airport", 52.17, 20.97], ["AMS", "amsterdam", "Amsterdam Airport Schiphol", 52.31, 4.76],
  ["CDG", "charles de gaulle", "Charles de Gaulle Airport", 49.01, 2.55], ["LHR", "heathrow", "Heathrow Airport", 51.47, -0.45],
  ["HEL", "helsinki", "Helsinki Airport", 60.32, 24.96], ["ZRH", "zurich", "Zurich Airport", 47.46, 8.55],
  ["ATH", "athens", "Athens International Airport", 37.94, 23.94], ["MAD", "madrid", "Adolfo Suárez Madrid–Barajas Airport", 40.47, -3.56],
  ["CAI", "cairo", "Cairo International Airport", 30.12, 31.41], ["ADD", "addis ababa", "Addis Ababa Bole International Airport", 8.98, 38.8],
  ["DEL", "delhi", "Indira Gandhi International Airport", 28.56, 77.1], ["SIN", "singapore", "Singapore Changi Airport", 1.36, 103.99],
  ["BKK", "bangkok", "Suvarnabhumi Airport", 13.69, 100.75], ["HKG", "hong kong", "Hong Kong International Airport", 22.31, 113.91],
  ["ICN", "seoul", "Incheon International Airport", 37.46, 126.44], ["PEK", "beijing", "Beijing Capital International Airport", 40.08, 116.58],
  ["PVG", "shanghai", "Shanghai Pudong International Airport", 31.14, 121.81], ["JFK", "new york", "John F. Kennedy International Airport", 40.64, -73.78],
  ["YYZ", "toronto", "Toronto Pearson International Airport", 43.68, -79.63], ["LIS", "lisbon", "Lisbon Airport", 38.77, -9.13]
].map(([iata, key, wiki, lat, lon]) => ({ iata, key, wiki, lat, lon, name: wiki, excl: HUB_EXCL[iata] }));

// Connecting itineraries via a hub when there is no direct flight: from → hub → to.
export async function connections(fromA, toA, toCity, max = 3) {
  const direct = haversineKm(fromA, toA[0]);
  const fromRoutes = await airportRoutes(fromA.wiki);
  const toKeys = routeKeys(toCity, toA);
  const cands = HUBS.filter((h) => haversineKm(h, fromA) > 150 && haversineKm(h, toA[0]) > 150)
    .map((h) => ({ h, ratio: (haversineKm(fromA, h) + haversineKm(h, toA[0])) / direct }))
    .filter((x) => x.ratio < 1.45)
    .map((x) => ({ ...x, leg1: matchRoutes(fromRoutes, [x.h.key, x.h.iata.toLowerCase(), x.h.wiki.toLowerCase().replace(/ (international )?airport$/, "")], x.h.excl) }))
    .filter((x) => x.leg1.size)
    .sort((a, b) => a.ratio - b.ratio).slice(0, 5);
  // one hub page at a time (Wikipedia rate-limits bursts of large pages); stop when enough are found
  const out = [];
  for (const x of cands) {
    if (out.length >= max) break;
    try {
      const leg2 = matchRoutes(await airportRoutes(x.h.wiki), toKeys);
      if (!leg2.size) continue;
      const [a1, a2] = await Promise.all([resolveAirlines(x.leg1), resolveAirlines(leg2)]);
      out.push({ hub: x.h, ratio: x.ratio, leg1: a1, leg2: a2 });
    } catch { /* skip this hub */ }
  }
  return out;
}

export async function entityMedia(qid) {
  const d = await fetchJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=claims|sitelinks|labels&languages=${LANG}|en&format=json&origin=*`);
  const e = d.entities?.[qid];
  if (!e) return {};
  const claim = (p) => (e.claims?.[p] || []).map((c) => c.mainsnak?.datavalue?.value).filter(Boolean);
  const ownTitle = e.sitelinks?.[`${LANG}wiki`]?.title, enTitle = e.sitelinks?.enwiki?.title;
  let summary = null;
  try {
    const title = ownTitle || enTitle;
    if (title) summary = await fetchJSON(`https://${ownTitle ? LANG : "en"}.wikipedia.org/api/rest_v1/page/summary/${enc(title)}`);
  } catch { /* no summary */ }
  return {
    label: e.labels?.[LANG]?.value || e.labels?.en?.value, images: claim("P18"), videos: claim("P10"),
    website: claim("P856")[0], summary: summary?.extract, wikiUrl: summary?.content_urls?.desktop?.page
  };
}

export async function commonsMedia(query, limit = 8) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${enc(query + " filetype:bitmap|video")}&gsrnamespace=6&gsrlimit=${limit}&prop=imageinfo&iiprop=url|mime&iiurlwidth=480&format=json&origin=*`;
  const d = await fetchJSON(url);
  return Object.values(d.query?.pages || {}).map((p) => ({ title: p.title, mime: p.imageinfo?.[0]?.mime || "", thumb: p.imageinfo?.[0]?.thumburl, url: p.imageinfo?.[0]?.url }));
}

// ---------- geocoding ----------
export async function geocode(q, countryCode) {
  const url = `https://nominatim.openstreetmap.org/search?q=${enc(q)}&format=json&limit=1&addressdetails=1&accept-language=${LANG}${countryCode ? `&countrycodes=${countryCode.toLowerCase()}` : ""}`;
  const d = await politeNominatim(url);
  return d[0] ? { lat: +d[0].lat, lon: +d[0].lon, name: d[0].name || d[0].display_name.split(",")[0], cc: (d[0].address?.country_code || "").toUpperCase() || null } : null;
}

// ---------- OpenStreetMap / Overpass ----------
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass.private.coffee/api/interpreter"];
let overpassDownUntil = 0;
export async function overpass(query) {
  const ask = (base) => fetchJSON(base, { timeout: 30000, cache: false, init: { method: "POST", body: "data=" + enc(query), headers: { "Content-Type": "application/x-www-form-urlencoded" } } })
    .then((d) => { if (!d.elements) throw new Error(t("празен отговор")); return d.elements; });
  if (Date.now() < overpassDownUntil) throw new Error(t("OpenStreetMap (Overpass) е временно претоварен — пропуснато."));
  try { return await Promise.any(OVERPASS.map(ask)); }
  catch {
    overpassDownUntil = Date.now() + 120000;
    throw new Error(t("OpenStreetMap (Overpass) сървърите са претоварени — използвани са само данни от Wikivoyage."));
  }
}
const elLatLon = (e) => ({ lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon });

// Fallback when Overpass is overloaded: Nominatim structured POI search (other OSM servers, 1 req/s).
async function nominatimPOIs(lat, lon, types, km = 1.5) {
  const dLat = km / 111, dLon = km / (111 * Math.cos(lat * Math.PI / 180));
  const box = `${lon - dLon},${lat + dLat},${lon + dLon},${lat - dLat}`;
  const out = [];
  for (const t of types) {
    try {
      const d = await politeNominatim(`https://nominatim.openstreetmap.org/search?amenity=${t}&viewbox=${box}&bounded=1&format=jsonv2&limit=40&extratags=1&namedetails=1`);
      for (const x of d) out.push({ type: x.osm_type, id: x.osm_id, lat: +x.lat, lon: +x.lon, tags: { ...(x.extratags || {}), ...(x.namedetails || {}), name: x.namedetails?.name || x.name || "", [x.category]: x.type } });
    } catch { /* skip this type */ }
  }
  return out;
}

export async function cityPOIs(lat, lon) {
  let src = "OpenStreetMap (Overpass)";
  const els = await overpass(`[out:json][timeout:25];(
    node["amenity"~"^(restaurant|fast_food|cafe)$"]["name"](around:1200,${lat},${lon});
    nwr["shop"="supermarket"]["name"](around:1500,${lat},${lon});
    nwr["tourism"~"^(hotel|hostel|motel|guest_house|apartment)$"]["name"](around:1800,${lat},${lon});
  ); out center tags 300;`).catch(async (err) => {
    const alt = await nominatimPOIs(lat, lon, ["restaurant", "cafe", "fast_food", "supermarket", "hotel", "hostel", "guest_house", "apartment"]);
    if (!alt.length) throw err;
    src = "Nominatim (OpenStreetMap)";
    return alt;
  });
  const food = [], shops = [], stays = [];
  const tr = (x) => t(x);   // в цикъла „t“ е заето от таговете на обекта
  for (const e of els) {
    const t = e.tags || {};
    if (!t.name) continue;
    const own = t[`name:${LANG}`] || t["name:en"];
    const base = { source: "osm", name: own && own !== t.name ? `${own} (${t.name})` : t.name, ...elLatLon(e), url: t.website || t["contact:website"] || "", hours: t.opening_hours || "", phone: t.phone || "",
      brand: t.brand || "", image: t.wikimedia_commons?.replace(/^File:/, "") || "", wikidata: t.wikidata || "", osm: `https://www.openstreetmap.org/${e.type}/${e.id}` };
    if (t.amenity) {
      food.push({ ...base, kind: t.amenity, cuisine: (t.cuisine || "").replace(/_/g, " ").replace(/;/g, ", "),
        diet: Object.keys(t).filter((k) => k.startsWith("diet:") && /yes|only/.test(t[k])).map((k) => k.slice(5)) });
    } else if (t.shop) {
      shops.push({ ...base, kind: t.shop, brand: t.brand || "" });
    } else if (t.tourism) {
      const amen = [];
      if (/wlan|yes|wifi/.test(t.internet_access || "")) amen.push("WiFi");
      if (t.parking || t["parking:fee"] || t.amenity === "parking") amen.push(tr("Паркинг"));
      if (t.swimming_pool || t.leisure === "swimming_pool") amen.push(tr("Басейн"));
      if (/yes|spa/.test(t.spa || t.sauna || "")) amen.push(tr("СПА"));
      if (t.restaurant === "yes" || t["amenity:restaurant"]) amen.push(tr("Ресторант"));
      if (t.bar === "yes") amen.push(tr("Бар"));
      if (t.wheelchair === "yes") amen.push(tr("Достъпно с инвалидна количка"));
      if (t.air_conditioning === "yes") amen.push(tr("Климатик"));
      stays.push({ ...base, kind: t.tourism === "apartment" ? "apartment" : t.tourism, stars: t.stars || "", amenities: amen, rooms: t.rooms || "" });
    }
  }
  return { food, shops, stays, source: src };
}

export async function fuelAndWash(points, washAt, type = "petrol") {
  // За газ (LPG) и метан (CNG) — само станции, които ги продават (по-редки → по-голям радиус).
  const gas = { lpg: '["fuel:lpg"="yes"]', cng: '["fuel:cng"="yes"]' }[type] || "";
  const parts = points.map((p) => `nwr["amenity"="fuel"]${gas}(around:${gas ? 15000 : 6000},${p.lat},${p.lon});`).join("");
  const wash = washAt ? `nwr["amenity"="car_wash"](around:4000,${washAt.lat},${washAt.lon});` : "";
  let source = "OpenStreetMap (Overpass)";
  const els = await overpass(`[out:json][timeout:30];(${parts}${wash}); out center tags 200;`).catch(async (err) => {
    const alt = [];
    if (gas) throw err;   // Nominatim не може да филтрира по вид гориво
    for (const p of points.slice(0, 6)) alt.push(...await nominatimPOIs(p.lat, p.lon, ["fuel"], 6));
    if (washAt) alt.push(...await nominatimPOIs(washAt.lat, washAt.lon, ["car_wash"], 4));
    if (!alt.length) throw err;
    source = "Nominatim (OpenStreetMap)";
    return alt;
  });
  const list = els.map((e) => ({ name: e.tags?.name || e.tags?.brand || (e.tags?.amenity === "car_wash" ? t("Автомивка") : t("Бензиностанция")), kind: e.tags?.amenity, brand: e.tags?.brand || "", ...elLatLon(e) }));
  const fuel = points.map((p) => list.filter((x) => x.kind === "fuel").sort((a, b) => haversineKm(p, a) - haversineKm(p, b))[0]).filter(Boolean);
  const washes = washAt ? list.filter((x) => x.kind === "car_wash").sort((a, b) => haversineKm(washAt, a) - haversineKm(washAt, b)).slice(0, 2) : [];
  return { fuel, washes, source };
}

// Live fuel prices from official open data where available (France: prix-carburants, Spain: MITECO geoportal).
export async function fuelPrices(code, p) {
  if (!p || p.lat == null) return null;
  if (code === "FR") {
    const where = enc(`within_distance(geom, geom'POINT(${p.lon} ${p.lat})', 10km)`);
    const d = await fetchJSON(`https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records?limit=60&where=${where}&select=gazole_prix,sp95_prix,e10_prix,sp98_prix,gplc_prix,gazole_maj`);
    const avg = (k) => { const v = (d.results || []).map((r) => +r[k]).filter((x) => x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const petrol = avg("e10_prix") ?? avg("sp95_prix") ?? avg("sp98_prix");
    return { diesel: avg("gazole_prix"), petrol, lpg: avg("gplc_prix"), currency: "EUR", stations: d.results?.length || 0, date: (d.results?.[0]?.gazole_maj || "").slice(0, 10), source: "prix-carburants.gouv.fr", url: "https://www.prix-carburants.gouv.fr/" };
  }
  return null;
}

// Видове гориво: мерна единица, стандартен разход/резервоар и ориентировъчна цена (€/единица), когато няма никакви данни.
// LPG и CNG: ако за държавата няма публикувана цена, тя се оценява от АКТУАЛНАТА цена на бензина там × ratio
// (типично съотношение в Европа: LPG ≈ 0,53 × бензин на литър, CNG ≈ 0,85 × бензин на килограм).
export const FUEL_TYPES = {
  petrol: { unit: "л", cons: 6.5, tank: 50, fallback: 1.75 },
  diesel: { unit: "л", cons: 6.5, tank: 50, fallback: 1.75 },
  lpg: { unit: "л", cons: 8.5, tank: 45, fallback: 0.85, ratio: 0.53 },
  cng: { unit: "кг", cons: 4.5, tank: 15, fallback: 1.45, ratio: 0.85 }
};
export const fuelSpec = (type) => FUEL_TYPES[type] || FUEL_TYPES.petrol;

// Актуални цени на горивата по държави (EUR за л/кг) — през проксито: бензин/дизел за ЕС и съседи от fuel-prices.eu
// (EU Weekly Oil Bulletin), останалите и LPG — от globalpetrolprices.com. Връща { [ISO2]: { petrol, diesel, lpg, date, source, url } };
// при грешка — {} (без изключение).
const fuelCache = {};
export async function fuelPricesFor(codes, type = "petrol") {
  const types = type === "lpg" ? ["lpg"] : [];
  const key = (c) => `${c}:${types.join(",")}`;
  const want = [...new Set((codes || []).filter((c) => /^[A-Z]{2}$/.test(c || "")))];
  const todo = want.filter((c) => !(key(c) in fuelCache));
  const result = () => Object.fromEntries(want.filter((c) => fuelCache[key(c)]).map((c) => [c, fuelCache[key(c)]]));
  if (todo.length) {
    try {
      const d = await fetchJSON(`${PROXY}/fuel`, { timeout: 20000, init: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ codes: todo, types }) } });
      const usd = (v) => (v != null && FX.rates?.USD ? +v / FX.rates.USD : null);
      const loc = (v, cur) => (v != null && cur ? toEUR({ amount: +v, currency: cur }) : null);
      const val = (p, k) => (p[k] != null ? +p[k] : loc(p[`${k}Local`], p[`${k}Currency`] || p.currency) ?? usd(p[`${k}Usd`])) || null;
      for (const c of todo) {
        const p = d?.prices?.[c];
        if (!p) { fuelCache[key(c)] = null; continue; }
        const petrol = val(p, "petrol"), diesel = val(p, "diesel"), lpg = val(p, "lpg");
        fuelCache[key(c)] = petrol || diesel || lpg ? { petrol, diesel, lpg, date: p.date || "", source: p.source || "", url: p.url || "",
          lpgSource: p.lpgSource || "", lpgDate: p.lpgDate || "", lpgUrl: p.lpgUrl || "" } : null;
      }
    } catch (e) { console.warn("fuel prices:", e.message); return result(); }
  }
  return result();
}

// Средна актуална цена (EUR за л/кг) за вида гориво в дадените държави → { price, derived, info: [{code, source, url, date, price, derived}] } или null.
// derived = цената за LPG/CNG е оценена от актуалната цена на бензина (няма публикувана цена за този вид гориво).
export function fuelFor(fuel, codes, type = "petrol") {
  const spec = fuelSpec(type);
  const one = (c, p) => {
    if (!p) return null;
    if (type === "lpg" && p.lpg != null) return { code: c, price: p.lpg, source: p.lpgSource || p.source, url: p.lpgUrl || p.url, date: p.lpgDate || p.date };
    if (spec.ratio) return p.petrol != null ? { code: c, price: +(p.petrol * spec.ratio).toFixed(3), source: p.source, url: p.url, date: p.date, derived: true } : null;
    const v = p[type] ?? p.petrol ?? p.diesel;
    return v != null ? { code: c, price: v, source: p.source, url: p.url, date: p.date } : null;
  };
  const info = [...new Set(codes || [])].map((c) => one(c, fuel?.[c])).filter(Boolean);
  if (!info.length) return null;
  return { price: info.reduce((a, x) => a + x.price, 0) / info.length, derived: info.some((x) => x.derived), info };
}

// ---------- routing ----------
export async function transit(from, to, date, hour = 8) {
  const query = (dt) => fetchJSON(`https://api.transitous.org/api/v5/plan?fromPlace=${from.lat},${from.lon}&toPlace=${to.lat},${to.lon}&time=${new Date(`${dt}T${String(hour).padStart(2, "0")}:00:00`).toISOString()}&numItineraries=4`, { timeout: 30000 });
  let d = await query(date), sampleDate = null;
  const usable = (x) => (x.itineraries || []).some((it) => it.legs.some((l) => l.mode !== "WALK"));
  if (!usable(d)) {
    const target = parseDate(date), probe = addDays(new Date(), 1);
    while (probe.getDay() !== target.getDay()) probe.setDate(probe.getDate() + 1);
    if (probe < target) { sampleDate = isoDate(probe); d = await query(sampleDate); }
  }
  const out = (d.itineraries || []).filter((it) => it.legs.some((l) => l.mode !== "WALK")).slice(0, 4).map((it) => ({
    start: it.startTime, end: it.endTime, duration: it.duration, transfers: it.transfers,
    legs: it.legs.filter((l) => l.mode !== "WALK" || l.duration > 600).map((l) => ({
      mode: l.mode, from: l.from?.name, to: l.to?.name, start: l.startTime, end: l.endTime,
      route: l.routeShortName || l.routeLongName || "", agency: l.agencyName || "", agencyUrl: l.agencyUrl || "", fareUrl: l.agencyFareUrl || "",
      tz: l.from?.tz
    }))
  }));
  out.sampleDate = sampleDate;
  return out;
}

export async function drive(from, to) {
  const d = await fetchJSON(`https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=simplified&geometries=geojson`);
  const r = d.routes?.[0];
  if (!r) return null;
  return { km: r.distance / 1000, sec: r.duration, coords: r.geometry.coordinates.map(([lo, la]) => ({ lat: la, lon: lo })) };
}

// ---------- calendar & weather ----------
export async function holidays(code, years) {
  const all = [];
  for (const y of years) {
    try { all.push(...await fetchJSON(`https://date.nager.at/api/v3/PublicHolidays/${y}/${code}`)); } catch { /* country not covered */ }
  }
  return all;
}

export async function weather(lat, lon, start, end) {
  const daysAhead = (parseDate(start) - new Date()) / 86400000;
  const vars = "temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code";
  if (daysAhead < 14) {
    const d = await fetchJSON(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=${vars}&timezone=auto&start_date=${start}&end_date=${isoDate(addDays(parseDate(start), Math.min(15, (parseDate(end) - parseDate(start)) / 86400000)))}`);
    return { kind: "forecast", daily: d.daily, utcOffset: d.utc_offset_seconds };
  }
  const shift = (s) => { const x = parseDate(s); x.setFullYear(x.getFullYear() - 1); return isoDate(x); };
  const lastYearEnd = parseDate(shift(end)) > addDays(new Date(), -3) ? isoDate(addDays(new Date(), -3)) : shift(end);
  const d = await fetchJSON(`https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&daily=${vars}&timezone=auto&start_date=${shift(start)}&end_date=${lastYearEnd}`);
  return { kind: "lastyear", daily: d.daily, utcOffset: d.utc_offset_seconds };
}

// UTC offset (seconds) of a place, from Open-Meteo's automatic time-zone detection.
export async function utcOffset(p) {
  if (!p || p.lat == null) return null;
  const d = await fetchJSON(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat.toFixed(3)}&longitude=${p.lon.toFixed(3)}&timezone=auto&forecast_days=1&daily=weather_code`);
  return d.utc_offset_seconds ?? null;
}
