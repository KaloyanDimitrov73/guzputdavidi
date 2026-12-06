import { fetchJSON, enc } from "./util.js?v=2026-12-11";

const API = "https://en.wikivoyage.org/w/api.php";
const LISTING_TYPES = ["see", "do", "eat", "drink", "sleep", "buy", "go", "listing", "marker"];

export async function wvPage(title) {
  const url = `${API}?action=parse&page=${enc(title)}&prop=wikitext&format=json&redirects=1&formatversion=2&origin=*`;
  const d = await fetchJSON(url);
  if (d.error) throw new Error(d.error.info);
  return { title: d.parse.title, text: d.parse.wikitext };
}

export async function wvSearch(query, limit = 8) {
  const url = `${API}?action=query&list=search&srsearch=${enc(query)}&srlimit=${limit}&format=json&origin=*`;
  const d = await fetchJSON(url);
  return d.query.search.map((s) => s.title);
}

export const wvUrl = (title) => `https://en.wikivoyage.org/wiki/${enc(title.replace(/ /g, "_"))}`;

// Finds the matching "}}" for a template starting at i, respecting nesting.
function templateEnd(text, i) {
  let depth = 0;
  for (let j = i; j < text.length - 1; j++) {
    if (text[j] === "{" && text[j + 1] === "{") { depth++; j++; }
    else if (text[j] === "}" && text[j + 1] === "}") { depth--; j++; if (depth === 0) return j + 1; }
  }
  return -1;
}

function splitTop(body) {
  const parts = [];
  let depthT = 0, depthL = 0, cur = "";
  for (let j = 0; j < body.length; j++) {
    const two = body.slice(j, j + 2);
    if (two === "{{") { depthT++; cur += two; j++; continue; }
    if (two === "}}") { depthT--; cur += two; j++; continue; }
    if (two === "[[") { depthL++; cur += two; j++; continue; }
    if (two === "]]") { depthL--; cur += two; j++; continue; }
    if (body[j] === "|" && depthT === 0 && depthL === 0) { parts.push(cur); cur = ""; continue; }
    cur += body[j];
  }
  parts.push(cur);
  return parts;
}

export function cleanWiki(s) {
  return String(s || "")
    .replace(/<ref[^>]*\/>|<ref[^>]*>[\s\S]*?<\/ref>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\{\{[^{}]*\}\}/g, "")
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, "$1")
    .replace(/\[https?:\/\/\S+\s([^\]]+)\]/g, "$1")
    .replace(/\[https?:\/\/\S+\]/g, "")
    .replace(/'''?/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&(yen|euro|pound|nbsp|amp|ndash|mdash|#\d+);/g, (_, e) => ({ yen: "¥", euro: "€", pound: "£", nbsp: " ", amp: "&", ndash: "–", mdash: "—" })[e] ?? String.fromCharCode(+e.slice(1)))
    .replace(/\s+/g, " ")
    .trim();
}

function headings(text) {
  const out = [];
  const re = /^(={2,4})\s*([^=].*?)\s*\1\s*$/gm;
  let m;
  while ((m = re.exec(text))) out.push({ pos: m.index, level: m[1].length, title: cleanWiki(m[2]) });
  return out;
}

const SECTION_TYPE = { see: "see", do: "do", eat: "eat", drink: "drink", sleep: "sleep", buy: "buy" };
const TIER = (h) => /budget|cheap/i.test(h) ? "budget" : /mid/i.test(h) ? "mid" : /splurge|luxury|upscale|expensive/i.test(h) ? "lux" : null;

export function parseListings(text, pageTitle) {
  const hs = headings(text);
  const out = [];
  const re = new RegExp(`\\{\\{\\s*(${LISTING_TYPES.join("|")})\\s*\\|`, "gi");
  let m;
  while ((m = re.exec(text))) {
    const start = m.index;
    const end = templateEnd(text, start);
    if (end < 0) continue;
    const body = text.slice(start + 2, end - 2);
    const [name0, ...rest] = splitTop(body);
    const p = {};
    for (const part of rest) {
      const k = part.indexOf("=");
      if (k > 0) p[part.slice(0, k).trim().toLowerCase()] = part.slice(k + 1).trim();
    }
    re.lastIndex = end;
    let type = name0.trim().toLowerCase();
    let h2 = "", h3 = "";
    for (const h of hs) {
      if (h.pos > start) break;
      if (h.level === 2) { h2 = h.title; h3 = ""; } else h3 = h.title;
    }
    if (type === "listing" || type === "marker") {
      type = (p.type || "").toLowerCase() || SECTION_TYPE[h2.toLowerCase().split(" ")[0]] || "other";
      if (type === "city" || type === "vicinity") continue;
    }
    const lat = parseFloat(p.lat), lon = parseFloat(p.long);
    const name = cleanWiki(p.name);
    if (!name) continue;
    out.push({
      source: "wikivoyage", page: pageTitle, type, section: h2, tier: TIER(h3) || TIER(h2),
      name, alt: cleanWiki(p.alt), url: p.url || "", address: cleanWiki(p.address),
      lat: isFinite(lat) ? lat : null, lon: isFinite(lon) ? lon : null,
      hours: cleanWiki(p.hours), price: cleanWiki(p.price), checkin: cleanWiki(p.checkin), checkout: cleanWiki(p.checkout),
      phone: cleanWiki(p.phone), image: (p.image || "").trim(), wikidata: (p.wikidata || "").trim(),
      wikipedia: (p.wikipedia || "").trim(), content: cleanWiki(p.content || p.description).slice(0, 420),
      priceYear: +(/^(\d{4})/.exec((p.lastedit || "").trim())?.[1] || 0) || null
    });
  }
  return out;
}

export function parseCities(text) {
  const i = text.search(/==\s*Cities\s*==/i);
  if (i < 0) return [];
  const sec = text.slice(i, text.indexOf("\n==", i + 10) > 0 ? text.indexOf("\n==", i + 10) : i + 6000);
  const cities = [];
  const re = /\{\{\s*marker\s*\|([^\n]*?)\}\}/gi;
  let m;
  while ((m = re.exec(sec))) {
    const p = {};
    splitTop(m[1]).forEach((part) => { const k = part.indexOf("="); if (k > 0) p[part.slice(0, k).trim()] = part.slice(k + 1).trim(); });
    const link = /\[\[([^|\]]+)/.exec(p.name || "");
    cities.push({ name: cleanWiki(p.name), page: link ? link[1] : cleanWiki(p.name), lat: +p.lat || null, lon: +p.long || null, wikidata: p.wikidata || "" });
  }
  if (!cities.length) {
    for (const l of sec.matchAll(/^\*\s*\[\[([^|\]]+)(?:\|([^\]]+))?\]\]/gm)) cities.push({ name: l[2] || l[1], page: l[1], lat: null, lon: null, wikidata: "" });
  }
  return cities.filter((c) => c.name);
}

export function parseDistricts(text, cityTitle) {
  const i = text.search(/==\s*Districts\s*==/i);
  if (i < 0) return [];
  const sec = text.slice(i, i + 8000);
  const prefix = cityTitle.replace(/ /g, "[ _]");
  const set = new Set();
  for (const m of sec.matchAll(new RegExp(`\\[\\[(${prefix}\\/[^|\\]]+)`, "g"))) set.add(m[1]);
  return [...set];
}

export function parseItineraries(text) {
  const i = text.search(/==\s*Itineraries\s*==/i);
  if (i < 0) return [];
  const sec = text.slice(i, text.indexOf("\n==", i + 10) > 0 ? text.indexOf("\n==", i + 10) : i + 4000);
  return [...sec.matchAll(/\[\[([^|\]#]+)/g)].map((m) => m[1]).filter((t) => !/^(File|Image):/i.test(t));
}

const CLOSED_RE = /closed\s*(?:on\s*)?(mon|tue|wed|thu|fri|sat|sun)/gi;
const DAY_IDX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, su: 0, mo: 1, tu: 2, we: 3, th: 4, fr: 5, sa: 6 };
export function closedDays(hours) {
  const set = new Set();
  if (!hours) return set;
  for (const m of hours.matchAll(CLOSED_RE)) set.add(DAY_IDX[m[1].toLowerCase()]);
  const range = /\b(mo|tu|we|th|fr|sa|su)[a-z]*\s*[-–]\s*(mo|tu|we|th|fr|sa|su)[a-z]*\b/i.exec(hours);
  if (range && !/daily|every day/i.test(hours) && !/,|;/.test(hours.slice(0, range.index + range[0].length + 15).slice(range.index + range[0].length))) {
    const a = DAY_IDX[range[1].toLowerCase()], b = DAY_IDX[range[2].toLowerCase()];
    const open = new Set();
    for (let d = a; ; d = (d + 1) % 7) { open.add(d); if (d === b) break; }
    for (let d = 0; d < 7; d++) if (!open.has(d)) set.add(d);
  }
  return set;
}

const SIGHT_KINDS = [
  ["museum", /museum|gallery|galleria|musée|museo|exhibit/i],
  ["religious", /church|cathedral|basilica|mosque|temple|monastery|shrine|synagogue|chapel|abbey/i],
  ["castle", /castle|palace|fortress|citadel|fort\b|palazzo|château|schloss/i],
  ["history", /ruin|ancient|roman|archaeolog|forum|amphitheat|historic|monument|memorial|old town|tower/i],
  ["nature", /park|garden|lake|mountain|hike|trail|forest|river|nature|botanic|waterfall|cave/i],
  ["view", /view|panoram|lookout|belvedere|miradouro|observation|summit/i],
  ["beach", /beach|plage|playa|spiaggia|coast|bay\b/i],
  ["market", /market|bazaar|mercato|mercado/i],
  ["entertainment", /theatre|theater|opera|concert|zoo|aquarium|stadium|amusement|show|club/i]
];
export const SIGHT_KIND_BG = {
  museum: "Музеи и галерии", religious: "Храмове", castle: "Замъци и дворци", history: "История и паметници",
  nature: "Природа и паркове", view: "Гледки", beach: "Плажове", market: "Пазари", entertainment: "Развлечения", other: "Други"
};
export function sightKind(l) {
  const t = `${l.name} ${l.alt} ${l.content}`;
  for (const [k, re] of SIGHT_KINDS) if (re.test(t)) return k;
  return l.type === "do" ? "entertainment" : "other";
}

export function stayKind(l) {
  const t = `${l.name} ${l.content}`;
  if (/hostel|dorm/i.test(t)) return "hostel";
  if (/\bhotel\b/i.test(l.name)) return /motel/i.test(l.name) ? "motel" : "hotel";
  if (/motel/i.test(t)) return "motel";
  if (/apartment|flat|airbnb|self-catering|studio/i.test(t)) return "apartment";
  if (/guest ?house|b&b|bed and breakfast|pension|inn\b|rooms/i.test(t)) return "guest_house";
  if (/camp/i.test(t)) return "camping";
  return "hotel";
}

export function discountHints(priceText) {
  if (!priceText) return [];
  return priceText.split(/[;,.(]/).map((s) => s.trim())
    .filter((s) => /student|reduced|concession|child|under|kids|senior|youth|family|free|EU citizens|discount|over 6\d/i.test(s))
    .slice(0, 3);
}
