import { esc, fmtTime, money, googleImages, googleSearch, gmapsSearch, hostOf, isWikimedia, locText, t } from "./util.js?v=2026-12-09";
import { LANG } from "./i18n.js?v=2026-12-09";
import { entityMedia, commonsMedia } from "./live.js?v=2026-12-09";
import { imageSearch, picsStrip } from "./pics.js?v=2026-12-09";

const KIND_COLOR = { flight: "#6b4fbb", transit: "#2a7ab0", car: "#2a7ab0", sight: "#c2410c", food: "#15803d", stay: "#0b6e69", tour: "#a16207", free: "#6b7280" };
const DAY_COLORS = ["#c2410c", "#2563eb", "#15803d", "#9333ea", "#b45309", "#0891b2", "#be123c", "#4d7c0f"];
let map, layer;

export function renderMap(el, days, onMore) {
  if (!window.L) { el.innerHTML = `<p class="note">${esc(t("Картата не можа да се зареди (няма връзка с CDN)."))}</p>`; return; }
  if (!map || map.getContainer() !== el) {
    map?.remove();
    map = window.L.map(el, { scrollWheelZoom: false });
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
  }
  layer?.remove();
  layer = window.L.layerGroup().addTo(map);
  const bounds = [];
  let seq = 0;
  days.forEach((day) => {
    const color = DAY_COLORS[(day.n - 1) % DAY_COLORS.length];
    const pts = day.items.filter((i) => i.lat != null && i.lon != null && isFinite(i.lat));
    if (pts.length > 1) window.L.polyline(pts.map((p) => [p.lat, p.lon]), { color, weight: 3, opacity: 0.7, dashArray: "6 6" }).addTo(layer);
    pts.forEach((it) => {
      // номерът на картата започва от 1 за показаните дни (it.lseq); it.seq е номерът в цялото пътуване
      const num = it.lseq ?? it.seq ?? ++seq;
      const icon = window.L.divIcon({ className: "pin", html: `<span style="background:${KIND_COLOR[it.kind] || color};border-color:${color}">${num}</span>`, iconSize: [num > 99 ? 32 : 26, 26], iconAnchor: [13, 13] });
      const m = window.L.marker([it.lat, it.lon], { icon }).addTo(layer);
      const div = document.createElement("div");
      div.className = "popup";
      div.innerHTML = `<b>№ ${num} · ${esc(t("Ден {n}", { n: day.n }))} · ${fmtTime(it.time)}</b>${it.seq && it.seq !== num ? ` <small>(${esc(t("№ {n} в цялото пътуване", { n: it.seq }))})</small>` : ""}<br>${esc(it.title)}${it.hours ? `<br><small>${esc(locText(it.hours))}</small>` : ""}${it.priceEur != null ? `<br>≈ ${money(it.priceEur, day.code)}` : ""}<br><button type="button" class="btn-link">${esc(t("Повече ▸"))}</button>`;
      div.querySelector("button").addEventListener("click", () => onMore(it));
      m.bindPopup(div);
      bounds.push([it.lat, it.lon]);
    });
  });
  if (bounds.length) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
  else map.setView([42.7, 23.3], 4);
  setTimeout(() => map.invalidateSize(), 50);
}

export async function openMore(item, dialog) {
  dialog.innerHTML = `<div class="modal-head"><h3>${esc(item.title)}</h3><button type="button" class="close" aria-label="${esc(t("Затвори"))}">×</button></div><div class="modal-body"><p class="note">${esc(t("Зареждане на снимки и видео…"))}</p></div>`;
  dialog.querySelector(".close").addEventListener("click", () => dialog.close());
  dialog.showModal();
  const body = dialog.querySelector(".modal-body");
  const name = item.name || item.title.replace(/^[^:]{2,24}:\s+/, "").replace(/\s*\([^)]*\)$/, "");
  const q = `${name} ${item.place || ""}`.trim();
  // Снимки: официален сайт / AI → Google Images → Openverse (без Wikimedia). Видео: Wikidata/Commons (само видео) + YouTube.
  const [ent, media, pics] = await Promise.all([
    item.wikidata ? entityMedia(item.wikidata).catch(() => ({})) : Promise.resolve({}),
    commonsMedia(q).catch(() => []),
    imageSearch(q, 9, item.url || "").catch(() => [])
  ]);
  const site = item.url || ent.website || "";
  const own = item.image && /^https?:/.test(item.image) && !isWikimedia(item.image)
    ? [{ thumb: item.image, full: item.image, title: name, official: !!hostOf(site) && hostOf(item.image).endsWith(hostOf(site)), src: t("AI маршрут (уеб търсене)") }] : [];
  const imgs = [...own, ...pics].filter((x, i, a) => a.findIndex((y) => y.thumb === x.thumb) === i).slice(0, 9);
  const videos = [...(ent.videos || []).map((f) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(f)}`), ...media.filter((m) => m.mime.startsWith("video/")).map((m) => m.url)];
  body.innerHTML = `
    ${ent.summary ? `<p>${esc(ent.summary)}</p>` : item.desc ? `<p>${esc(item.desc)}</p>` : ""}
    <div class="gallery">${picsStrip(imgs, q)}</div>
    <p><a href="${esc(googleImages(q))}" target="_blank" rel="noopener"><b>${esc(t("Още снимки в Google Images ▸"))}</b></a></p>
    ${videos.length ? `<h4>${esc(t("Видео"))}</h4><video controls preload="none" src="${esc(videos[0])}"></video>` : ""}
    <p>${[site && `<a href="${esc(site)}" target="_blank" rel="noopener"><b>${esc(t("Официален сайт"))}</b></a>`, `<a href="${esc(googleSearch(q))}" target="_blank" rel="noopener">Google</a>`, ent.wikiUrl && `<a href="${esc(ent.wikiUrl)}" target="_blank" rel="noopener">${esc(t("Уикипедия"))}</a>`,
      `<a href="https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=${LANG}" target="_blank" rel="noopener">${esc(t("Видеа в YouTube"))}</a>`,
      `<a href="${esc(gmapsSearch(q))}" target="_blank" rel="noopener">${esc(t("Отзиви"))}</a>`].filter(Boolean).join(" · ")}</p>
    <p class="note">${esc(t("Снимки: официалният сайт, AI маршрутът, Google Images и Openverse."))}</p>`;
}
