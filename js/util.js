import { t, LANG, locale } from "./i18n.js?v=2026-12-09";
export { t };
export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const enc = encodeURIComponent;

let regionNames;
// Име на държава на езика на сайта.
export const countryName = (code) => { try { regionNames ??= new Intl.DisplayNames([LANG], { type: "region" }); return regionNames.of(code) || code; } catch { return code; } };
export const enCountry = (code) => { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) || code; } catch { return code; } };

export const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const parseDate = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
export const fmtDate = (d) => (typeof d === "string" ? parseDate(d) : d).toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short", year: "numeric" });
export const fmtTime = (mins) => `${String(Math.floor(mins / 60) % 24).padStart(2, "0")}:${String(Math.round(mins % 60)).padStart(2, "0")}`;
export const toMins = (hhmm) => { const m = /(\d{1,2})[:.](\d{2})/.exec(hhmm || ""); return m ? +m[1] * 60 + +m[2] : null; };
export const fmtDur = (sec) => { const m = Math.round(sec / 60); return m >= 60 ? t("{h} ч {m} мин", { h: Math.floor(m / 60), m: m % 60 }) : t("{m} мин", { m }); };
export const PROXY = "https://api.guzputdavidi.org";

export function haversineKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

const memo = new Map();
export async function fetchJSON(url, { timeout = 25000, init, text = false, cache = true } = {}) {
  const key = url + (init?.body || "");
  if (cache && memo.has(key)) return memo.get(key);
  const p = (async () => {
    for (let attempt = 0; ; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeout);
      try {
        const r = await fetch(url, { ...init, signal: ctrl.signal });
        if ((r.status === 429 || r.status === 502 || r.status === 503) && attempt < 2) {
          const wait = (+r.headers.get("retry-after") || 0) * 1000 || 1500 * (attempt + 1) ** 2;
          await new Promise((res) => setTimeout(res, Math.min(wait, 8000)));
          continue;
        }
        if (!r.ok) {
          // Покажи и съобщението на услугата (напр. OpenRouter: „No endpoints found…“), не само кода.
          let why = "";
          try { const b = await r.text(); try { const j = JSON.parse(b); why = j.error?.message || j.message || (typeof j.error === "string" ? j.error : ""); } catch { why = b; } } catch { /* без тяло */ }
          why = String(why || "").replace(/\s+/g, " ").trim().slice(0, 300);
          throw new Error(`HTTP ${r.status} — ${new URL(url).host}${why ? `: ${why}` : ""}`);
        }
        return text ? r.text() : r.json();
      } finally { clearTimeout(timer); }
    }
  })();
  if (cache) {
    memo.set(key, p);
    p.catch(() => memo.delete(key));
  }
  return p;
}

let lastNominatim = 0;
export async function politeNominatim(url) {
  const wait = Math.max(0, lastNominatim + 1100 - Date.now());
  lastNominatim = Date.now() + wait;
  if (wait) await new Promise((r) => setTimeout(r, wait));
  return fetchJSON(url);
}

// Money parsing: returns {amount, currency} for the first (lowest) price found in free text.
const CUR = [
  [/€|eur\b|euro/i, "EUR"], [/лв|bgn/i, "BGN"], [/£|gbp/i, "GBP"], [/us\$|usd|\$/i, "USD"], [/¥|jpy|yen/i, "JPY"],
  [/chf/i, "CHF"], [/czk|kč/i, "CZK"], [/huf|ft\b/i, "HUF"], [/pln|zł/i, "PLN"], [/ron|lei\b/i, "RON"], [/try|tl\b|₺/i, "TRY"],
  [/thb|baht|฿/i, "THB"], [/sek/i, "SEK"], [/nok/i, "NOK"], [/dkk/i, "DKK"], [/rsd|din/i, "RSD"], [/aed/i, "AED"]
];
export function parsePrice(text, fallbackCurrency) {
  if (!text) return null;
  if (/^\s*(free|безплатно|gratis|no charge)/i.test(text)) return { amount: 0, currency: fallbackCurrency || "EUR" };
  const num = /(\d{1,3}(?:[ ,.]\d{3})+|\d+(?:[.,]\d{1,2})?)/.exec(text.replace(/(\d)\s+(?=\d{3}\b)/g, "$1"));
  if (!num) return /free/i.test(text) ? { amount: 0, currency: fallbackCurrency || "EUR" } : null;
  let raw = num[1];
  raw = /[.,]\d{3}$/.test(raw) && !/[.,]\d{1,2}$/.test(raw) ? raw.replace(/[ ,.]/g, "") : raw.replace(/[ ](?=\d)/g, "").replace(",", ".");
  let cur = /yuan|rmb|cny|元/i.test(text) ? "CNY" : CUR.find(([re]) => re.test(text))?.[1];
  // ¥ is also the yuan sign; "$" is shared by many dollar currencies — prefer the local one.
  if (cur === "JPY" && fallbackCurrency === "CNY" && !/jpy|yen/i.test(text)) cur = "CNY";
  if (cur === "USD" && /^[A-Z]{2}D$/.test(fallbackCurrency || "") && !/us\$|usd/i.test(text)) cur = fallbackCurrency;
  return { amount: parseFloat(raw), currency: cur || fallbackCurrency || "EUR" };
}

export const FX = { rates: null, date: null };
export function toEUR(p) {
  if (!p) return null;
  if (p.currency === "EUR") return p.amount;
  const r = FX.rates?.[p.currency];
  return r ? p.amount / r : null;
}
export const fromEUR = (eur, cur) => (eur == null ? null : cur === "EUR" ? eur : FX.rates?.[cur] ? eur * FX.rates[cur] : null);
export const fmtEUR = (n) => n == null ? "—" : `${n < 10 ? n.toFixed(2) : Math.round(n)} €`;
export function fmtAmt(n, cur) {
  if (n == null) return "—";
  if (cur === "EUR") return fmtEUR(n);
  const v = n >= 100 ? Math.round(n).toLocaleString(locale()) : n.toFixed(n < 10 ? 2 : 0);
  return `${v} ${cur}`;
}

// Currencies: destination currency first, then the traveller's home currency.
export const CURR = { home: "EUR", homeCode: "BG", byCountry: {} };
export function money(eur, code, priceObj) {
  if (eur == null && priceObj) eur = toEUR(priceObj);
  if (eur == null && !priceObj) return "—";
  if (eur === 0 || priceObj?.amount === 0) return t("безплатно");
  const dest = CURR.byCountry[code] || CURR.home, home = CURR.home;
  const parts = [];
  if (priceObj && priceObj.currency !== dest) parts.push(fmtAmt(priceObj.amount, priceObj.currency));
  const destAmt = priceObj?.currency === dest ? priceObj.amount : fromEUR(eur, dest);
  if (destAmt != null) parts.push(fmtAmt(destAmt, dest));
  const homeAmt = fromEUR(eur, home);
  if (home !== dest && homeAmt != null) parts.push(fmtAmt(homeAmt, home));
  const [first, ...rest] = [...new Set(parts)];
  return first ? `${first}${rest.length ? ` (≈ ${rest.join(" / ")})` : ""}` : "—";
}

// Inflation (World Bank, % per year) used to bring old prices to today's level.
export const INFL = {};
export const THIS_YEAR = new Date().getFullYear();
export function inflationFactor(code, fromYear) {
  const series = INFL[code];
  if (!series || !fromYear || fromYear >= THIS_YEAR) return null;
  const years = Object.keys(series).map(Number).sort();
  const last = series[years.at(-1)];
  let f = 1;
  for (let y = fromYear + 1; y <= THIS_YEAR; y++) f *= 1 + (series[y] ?? last) / 100;
  return f;
}
// Returns {eur, eurToday, factor, year} for a price object seen in a given year.
export function priceNow(priceObj, year, code) {
  const eur = toEUR(priceObj);
  if (eur == null) return null;
  const factor = inflationFactor(code, year);
  return { eur, eurToday: factor ? toEUR({ amount: priceObj.amount * factor, currency: priceObj.currency }) : eur, factor, year };
}

export const linkList = (links) => `<ul class="links">${links.filter(Boolean).map((l) =>
  `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a></li>`).join("")}</ul>`;
export const ext = (url, label) => url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>` : "";
export const commonsThumb = (file, w = 500) => file ? `https://commons.wikimedia.org/wiki/Special:FilePath/${enc(file.replace(/^(File|Файл):/i, ""))}?width=${w}` : null;
export const googleImages = (q) => `https://www.google.com/search?tbm=isch&hl=${LANG}&q=${enc(q)}`;
export const googleSearch = (q) => `https://www.google.com/search?hl=${LANG}&q=${enc(q)}`;
export const gmapsSearch = (q) => `https://www.google.com/maps/search/?api=1&query=${enc(q)}&hl=${LANG}`;
export const hostOf = (u) => { try { return new URL(u).host.replace(/^www\./, ""); } catch { return ""; } };
export const isWikimedia = (u) => /(^|\.)(wikimedia|wikipedia|wikidata|wikivoyage)\.org$/i.test(hostOf(u));
// Placeholder for an image-preview strip; filled lazily by js/pics.js (site = официалният сайт на обекта — снимките от него са първи).
export const picsHtml = (query, n = 3, first = "", site = "") => `<div class="pics-wrap"><div class="pics" data-pics="${esc(query)}" data-n="${n}" data-first="${esc(first && !isWikimedia(first) ? first : "")}" data-site="${esc(site || "")}"></div><a class="pics-more" href="${esc(googleImages(query))}" target="_blank" rel="noopener">${t("Още снимки в Google Images ▸")}</a></div>`;

// Превод на работно време и бележки за цени от английски (Wikivoyage, OpenStreetMap) на езика на сайта:
// български — речник по-долу; немски/руски — само дни и месеци; английски — без промяна.
const BG_MON = { jan: "яну", feb: "фев", mar: "мар", apr: "апр", may: "май", jun: "юни", jul: "юли", aug: "авг", sep: "сеп", oct: "окт", nov: "ное", dec: "дек" };
const BG_DAY = { mo: "пн", tu: "вт", we: "ср", th: "чт", fr: "пт", sa: "сб", su: "нд" };
const GLOSSARY = [
  [/\b24\/7\b/gi, "денонощно"], [/\b(daily|every day|all week)\b/gi, "всеки ден"], [/\bPH\b/g, "официални празници"], [/\bSH\b/g, "училищни ваканции"],
  [/\b(off|closed)\b/gi, "затворено"], [/\bopen\b/gi, "отворено"], [/\bexcept\b/gi, "освен"], [/\bnoon\b/gi, "12:00"], [/\bmidnight\b/gi, "24:00"],
  [/\b(last (admission|entry))\b/gi, "последен вход"], [/\bsummer\b/gi, "лято"], [/\bwinter\b/gi, "зима"], [/\bweekends?\b/gi, "събота и неделя"], [/\bweekdays\b/gi, "делнични дни"],
  [/\bfree (entry|admission)\b/gi, "безплатен вход"], [/\bfree\b/gi, "безплатно"], [/\b(entry|admission|entrance)\b/gi, "вход"], [/\btickets?\b/gi, "билет"],
  [/\badults?\b/gi, "възрастни"], [/\b(children|child|kids)\b/gi, "деца"], [/\bstudents?\b/gi, "студенти"], [/\bseniors?\b/gi, "пенсионери"], [/\bfamil(y|ies)\b/gi, "семейство"],
  [/\breduced\b/gi, "намален"], [/\bconcessions?\b/gi, "с намаление"], [/\bunder\b/gi, "под"], [/\bover\b/gi, "над"], [/\byears?( old)?\b/gi, "г."],
  [/\bper person\b/gi, "на човек"], [/\bper night\b/gi, "на нощ"], [/\bper day\b/gi, "на ден"], [/\bdoubles?\b/gi, "двойна стая"], [/\bsingles?\b/gi, "единична стая"], [/\btwins?\b/gi, "стая с 2 легла"],
  [/\bdorms?( beds?)?\b/gi, "легло в общо помещение"], [/\brooms?\b/gi, "стая"], [/\bbreakfast included\b/gi, "със закуска"], [/\bincluded\b/gi, "включено"], [/\bincluding\b/gi, "включително"],
  [/\bmains?\b/gi, "основни ястия"], [/\bmeals?\b/gi, "хранене"], [/\bfrom\b/gi, "от"], [/\b(up )?to\b/gi, "до"], [/\band\b/gi, "и"], [/\bor\b/gi, "или"], [/\bwith\b/gi, "с"], [/\bapprox(imately|\.)?\b/gi, "около"],
  [/\bmonth\b/gi, "месеца"], [/\bweek\b/gi, "седмицата"], [/\bon\b/gi, "в"], [/\bfirst\b/gi, "първата"], [/\blast\b/gi, "последната"], [/\bthe\b\s*/gi, ""], [/\b(of|a|an)\b\s*/gi, ""], [/\bg\.\s*г\./g, "г."]
];
const DAY_LANG = {
  de: { mo: "Mo", tu: "Di", we: "Mi", th: "Do", fr: "Fr", sa: "Sa", su: "So" },
  ru: { mo: "пн", tu: "вт", we: "ср", th: "чт", fr: "пт", sa: "сб", su: "вс" }
};
const MON_LANG = {
  de: { jan: "Jan", feb: "Feb", mar: "Mär", apr: "Apr", may: "Mai", jun: "Jun", jul: "Jul", aug: "Aug", sep: "Sep", oct: "Okt", nov: "Nov", dec: "Dez" },
  ru: { jan: "янв", feb: "фев", mar: "мар", apr: "апр", may: "май", jun: "июн", jul: "июл", aug: "авг", sep: "сен", oct: "окт", nov: "ноя", dec: "дек" }
};
const DAY_RX = /\b(mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs?|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)s?\b\.?/gi;
const MON_RX = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?/gi;
const OSM_DAY_RX = /\b(Mo|Tu|We|Th|Fr|Sa|Su)\b(?=\s*[-–,;:\d]|\s*$|\s+(?:off|closed))/g;
export function locText(s) {
  if (!s || !/[a-z]/i.test(s) || LANG === "en") return s || "";
  if (LANG !== "bg") {
    const D = DAY_LANG[LANG], M = MON_LANG[LANG];
    if (!D) return s;
    return String(s).replace(MON_RX, (m, k) => M[k.toLowerCase()]).replace(DAY_RX, (m, k) => D[k.slice(0, 2).toLowerCase()])
      .replace(OSM_DAY_RX, (m, k) => D[k.toLowerCase()]).replace(/\b(off|closed)\b/gi, LANG === "de" ? "geschlossen" : "закрыто").replace(/\b24\/7\b/g, LANG === "de" ? "rund um die Uhr" : "круглосуточно");
  }
  let t = String(s)
    .replace(/(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/gi, (_, h, m, ap) => `${String((+h % 12) + (/p/i.test(ap) ? 12 : 0)).padStart(2, "0")}:${m || "00"}`)
    .replace(MON_RX, (m, k) => BG_MON[k.toLowerCase()])
    .replace(DAY_RX, (m, k) => BG_DAY[k.slice(0, 2).toLowerCase()])
    .replace(OSM_DAY_RX, (m, k) => BG_DAY[k.toLowerCase()])
    .replace(/(\d+)s\b/g, "$1 г.");
  for (const [re, bg] of GLOSSARY) t = t.replace(re, bg);
  return t.replace(/\s*[-–]\s*(?=\S)/g, "–");
}
export const bgText = locText;   // старо име
