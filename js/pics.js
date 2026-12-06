// Снимки за прегледите (без Wikimedia):
//   1) снимка от официалния сайт / от AI маршрута (уеб търсене);
//   2) резултатите от Google Images — чрез сайта (проксито: общ кеш → Serper.dev → Unsplash → Pixabay, по подразбиране), със собствен ключ за Serper.dev
//      (препоръчително) или Google Programmable Search; снимките от сайта на самия обект са първи;
//   3) Openverse (Flickr и други колекции), с изключени Wikimedia източници — при „none“ или изчерпана квота.
import { fetchJSON, enc, esc, googleImages, hostOf, isWikimedia, PROXY, t } from "./util.js?v=2026-12-11";
import { LANG } from "./i18n.js?v=2026-12-11";

// provider: "site" (проксито на сайта) | "serper" (собствен ключ; без ключ → проксито) | "google" | "none"
export const IMG = { provider: "site", key: "", cx: "" };
export const setImageSearch = (cfg) => { Object.assign(IMG, cfg); googleDownUntil = 0; ownDownUntil = 0; };
// Собственият ключ (Serper.dev или Google Programmable Search) замества този на сайта. Ако не е попълнен или не работи
// (грешен ключ, изчерпана квота), автоматично се използва търсенето през сайта.
let ownDownUntil = 0;
const ownMode = () => (Date.now() < ownDownUntil ? null
  : IMG.provider === "serper" && IMG.key ? "serper"
  : IMG.provider === "google" && IMG.key && IMG.cx ? "google" : null);
const ownSerper = () => ownMode() === "serper";
const googleOn = () => IMG.provider !== "none" && !!(ownMode() || PROXY);

const cache = new Map();
const LS = "wl-img:";
const lsGet = (k) => { try { const v = JSON.parse(localStorage.getItem(LS + k) || "null"); return v && Date.now() - v.t < 7 * 864e5 ? v.list : null; } catch { return null; } };
const lsSet = (k, list) => { try { localStorage.setItem(LS + k, JSON.stringify({ t: Date.now(), list })); } catch { /* пълно хранилище */ } };

async function serper(q) {
  const d = ownSerper()
    ? await fetchJSON("https://google.serper.dev/images", { timeout: 15000, init: {
      method: "POST", headers: { "X-API-KEY": IMG.key, "Content-Type": "application/json" }, body: JSON.stringify({ q, hl: LANG, num: 10 }) } })
    : await fetchJSON(`${PROXY}/images`, { timeout: 15000, init: {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q, hl: LANG }) } });
  return (d.images || []).map((x) => ({ thumb: x.thumbnailUrl || x.imageUrl, full: x.imageUrl, title: x.title, page: x.link, src: x.source }));
}
async function googleCse(q) {
  const d = await fetchJSON(`https://www.googleapis.com/customsearch/v1?key=${enc(IMG.key)}&cx=${enc(IMG.cx)}&searchType=image&num=10&safe=active&hl=${LANG}&q=${enc(q)}`, { timeout: 15000 });
  return (d.items || []).map((x) => ({ thumb: x.image?.thumbnailLink || x.link, full: x.link, title: x.title, page: x.image?.contextLink || x.link }));
}

let googleDownUntil = 0;   // изчерпана квота / грешен ключ → временно само Openverse
export let lastImageError = "";
const inflight = new Map();   // една заявка за една и съща фраза, дори ако няколко прегледа я искат едновременно
function google(q) {
  if (!googleOn() || Date.now() < googleDownUntil) return Promise.resolve([]);
  const k = `${ownMode() === "google" ? "google" : "serper"}|${LANG}|${q}`;
  const hit = lsGet(k);
  if (hit) return Promise.resolve(hit);
  if (!inflight.has(k)) inflight.set(k, googleFetch(q, k).finally(() => inflight.delete(k)));
  return inflight.get(k);
}
async function googleFetch(q, k) {
  try {
    const mode = ownMode();
    let raw;
    try { raw = await (mode === "google" ? googleCse(q) : serper(q)); }
    catch (e) {
      if (!mode || !PROXY) throw e;
      // собственият ключ не работи → 10 мин през сайта и съобщение в „Снимки“
      ownDownUntil = Date.now() + 10 * 60000;
      lastImageError = t("Вашият ключ за снимки не работи ({err}) — временно се използва търсенето през сайта.", { err: e.message });
      window.dispatchEvent(new CustomEvent("wl-img-error", { detail: lastImageError }));
      raw = await serper(q);
    }
    const list = raw.map((x) => ({ ...x, src: x.src || "Google Images" }));
    // Адресите на Pixabay важат само 24 ч — не ги пазим 7 дни в браузъра (проксито ги кешира за 1 ден).
    if (!list.some((x) => x.src === "Pixabay")) lsSet(k, list);
    return list;
  } catch (e) {
    googleDownUntil = Date.now() + 5 * 60000;
    lastImageError = `Google Images: ${e.message}`;
    window.dispatchEvent(new CustomEvent("wl-img-error", { detail: lastImageError }));
    return [];
  }
}

let ovDownUntil = 0;   // Openverse: ~20 анонимни заявки/мин
async function openverse(q, n) {
  if (Date.now() < ovDownUntil) return [];
  const r = await fetch(`https://api.openverse.org/v1/images/?q=${enc(q)}&page_size=${n}&mature=false&excluded_source=wikimedia`).catch(() => null);
  if (!r || !r.ok) { ovDownUntil = Date.now() + 60000; return []; }
  const d = await r.json();
  return (d.results || []).map((r) => ({ thumb: r.thumbnail, full: r.url, title: r.title, page: r.foreign_landing_url, src: "Openverse" }));
}

// site: официалният сайт на обекта — снимките от неговия домейн са първи.
export function imageSearch(q, n = 6, site = "") {
  const key = `${q}|${n}|${site}`;   // google() пази резултатите по фраза (памет + localStorage 7 дни), така че различните n не харчат нови заявки
  if (!cache.has(key)) {
    cache.set(key, (async () => {
      let list = await google(q);
      const h = hostOf(site);
      if (h) {
        const own = (x) => hostOf(x.page).endsWith(h);
        list = [...list.filter(own).map((x) => ({ ...x, official: true })), ...list.filter((x) => !own(x))];
      }
      if (list.length < n) { try { list = [...list, ...await openverse(q, n)]; } catch { /* лимит / офлайн */ } }
      return list.filter((x) => x.thumb && !isWikimedia(x.thumb) && !isWikimedia(x.full) && !isWikimedia(x.page)).slice(0, n);
    })());
  }
  return cache.get(key);
}

export function picsStrip(list, q) {
  if (!list.length) return `<span class="note">${esc(t("Няма намерени снимки —"))} <a href="${esc(googleImages(q))}" target="_blank" rel="noopener">${esc(t("вижте в Google Images"))}</a>.</span>`;
  return list.map((x) => {
    const title = `${x.official ? `${t("От официалния сайт")} · ` : x.src ? `${x.src} · ` : ""}${x.title || ""}`;
    const fallback = x.full && x.full !== x.thumb ? `if(!this.dataset.f){this.dataset.f=1;this.src='${esc(x.full).replace(/'/g, "%27")}'}else ` : "";
    return `<a href="${esc(x.page || x.full)}" target="_blank" rel="noopener" title="${esc(title)}"${x.official ? ' class="official"' : ""}><img src="${esc(x.thumb)}" alt="${esc(x.title || q)}" loading="lazy" referrerpolicy="no-referrer" onerror="${fallback}this.parentNode.remove()"></a>`;
  }).join("");
}

let observer;
export function hydratePics(root) {
  const els = root.querySelectorAll(".pics[data-pics]:not([data-done])");
  const fill = async (el) => {
    el.dataset.done = "1";
    const q = el.dataset.pics, n = +el.dataset.n || 3;
    el.innerHTML = `<span class="note">${esc(t("снимки…"))}</span>`;
    const list = [...await imageSearch(q, n, el.dataset.site || "")];
    const site = hostOf(el.dataset.site || ""), first = el.dataset.first;
    if (first) list.unshift({ thumb: first, full: first, title: q, official: !!site && hostOf(first).endsWith(site), src: t("AI маршрут (уеб търсене)") });
    el.innerHTML = picsStrip(list.filter((x, i, a) => a.findIndex((y) => y.thumb === x.thumb) === i).slice(0, n), q);
  };
  if (!("IntersectionObserver" in window)) { els.forEach(fill); return; }
  observer ??= new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { observer.unobserve(e.target); fill(e.target); }
  }), { rootMargin: "200px" });
  els.forEach((el) => observer.observe(el));
}
