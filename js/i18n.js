// Езици на сайта. Оригиналът е на български; преводите са речници „български текст → превод“
// (както при gettext), така че липсващ превод просто показва българския текст.
//   t("Ден {n}", { n: 3 })  →  "Day 3"
// t() се вика само по време на работа (не при зареждане на модул) — речникът се зарежда асинхронно.

export const LANGS = {
  bg: { label: "Български", short: "BG", locale: "bg-BG", name: "Bulgarian", title: "Гъз път да види!" },
  en: { label: "English", short: "EN", locale: "en-GB", name: "English", title: "May the ass see a road!" },
  de: { label: "Deutsch", short: "DE", locale: "de-DE", name: "German", title: "Möge der Arsch eine Straße sehen!" },
  ru: { label: "Русский", short: "RU", locale: "ru-RU", name: "Russian", title: "Пусть жопа увидит дорогу!" }
};

function pickLang() {
  const q = new URLSearchParams(location.search).get("lang");
  if (q && LANGS[q]) { try { localStorage.setItem("wl-lang", q); } catch { /* storage blocked */ } return q; }
  try { const s = localStorage.getItem("wl-lang"); if (s && LANGS[s]) return s; } catch { /* storage blocked */ }
  return "bg";
}

export const LANG = pickLang();
export const locale = () => LANGS[LANG].locale;
export const langName = () => LANGS[LANG].name;   // за AI инструкциите („пиши на …“)
let DICT = {};

export async function loadLang() {
  document.documentElement.lang = LANG;
  if (LANG === "bg") return;
  try { DICT = (await import(`./i18n/${LANG}.js?v=2026-12-11`)).default || {}; }
  catch (e) { console.error("i18n:", e); DICT = {}; }
}

export function t(s, vars) {
  let r = DICT[s] ?? s;
  if (vars) r = r.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k] ?? "") : m));
  return r;
}

// Статичният HTML е написан на български; при друг език текстовете и атрибутите се превеждат на място.
const ATTRS = ["placeholder", "aria-label", "title", "content", "alt"];
export function translateDom(root = document.body) {
  if (LANG === "bg") return;
  const tr = (s) => { const k = s.replace(/\s+/g, " ").trim(); return k && DICT[k] != null ? s.replace(s.trim(), DICT[k]) : null; };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => n.parentElement && !n.parentElement.closest("script,style,[data-no-i18n]") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) { const v = tr(n.nodeValue); if (v != null) n.nodeValue = v; }
  root.querySelectorAll("[data-i18n-html]").forEach((el) => { const k = el.dataset.i18nHtml; if (DICT[k] != null) el.innerHTML = DICT[k]; });
  for (const a of ATTRS) root.querySelectorAll(`[${a}]`).forEach((el) => {
    if (el.closest("[data-no-i18n]")) return;
    const v = tr(el.getAttribute(a)); if (v != null) el.setAttribute(a, v);
  });
}

export function setLang(code) {
  if (!LANGS[code] || code === LANG) return;
  try { localStorage.setItem("wl-lang", code); } catch { /* storage blocked */ }
  const u = new URL(location.href);
  u.searchParams.set("lang", code);
  location.href = u.toString();
}
