import { $, esc, t, fmtDate, fmtTime, fmtDur, linkList, ext, isWikimedia, locText, countryName, enCountry, parseDate, FX, CURR, money, fmtAmt, fromEUR, picsHtml, googleSearch, gmapsSearch, THIS_YEAR, INFL } from "./util.js?v=2026-12-11";
import { LANG, locale } from "./i18n.js?v=2026-12-11";
import { financeReport } from "./report.js?v=2026-12-11";
import { hydratePics } from "./pics.js?v=2026-12-11";
import { SIGHT_KIND_BG } from "./wikivoyage.js?v=2026-12-11";
import { renderMap, openMore } from "./map.js?v=2026-12-11";
import { modeBg } from "./planner.js?v=2026-12-11";
import { EU_EEA_CH, fuelSpec } from "./live.js?v=2026-12-11";
import { verifyHtml, verifySummary, priceCell } from "./verify.js?v=2026-12-11";

// Българските текстове са ключове за превода — t() се вика при показване.
const KIND_BG = { flight: "полет", transit: "транспорт", car: "кола", sight: "забележителност", food: "храна", stay: "настаняване", tour: "гид/тур", free: "свободно" };
const STAY_BG = { hotel: "Хотел", motel: "Мотел", hostel: "Хостел", guest_house: "Къща за гости", apartment: "Апартамент / Airbnb", camping: "Къмпинг" };
const TIER_BG = { budget: "икономичен", mid: "среден", lux: "луксозен" };
const MEAL_BG = { breakfast: "закуска", lunch: "обяд", dinner: "вечеря" };
const PREF_BG = { vegetarian: "вегетарианско", vegan: "веган", halal: "халал", kosher: "кошер", gluten_free: "без глутен", local: "местна кухня" };
const STATUS_BG = { student: "студент", pensioner: "пенсионер", refugee: "бежанец", disabled: "с увреждане" };
const WMO = (c) => c == null ? "" : c === 0 ? `☀️ ${t("ясно")}` : c <= 3 ? `⛅ ${t("облачно")}` : c <= 48 ? `🌫 ${t("мъгла")}` : c <= 67 ? `🌧 ${t("дъжд")}` : c <= 77 ? `❄️ ${t("сняг")}` : c <= 82 ? `🌦 ${t("превалявания")}` : `⛈ ${t("гръмотевици")}`;
const WEATHER_KIND = { forecast: "прогноза", lastyear: "същите дати миналата година" };
const tierLabel = (k) => t(TIER_BG[k] || k);
const hasPos = (it) => it.lat != null && it.lon != null && isFinite(it.lat) && isFinite(it.lon);

let state;

// На телефон таблиците се показват като карти (CSS .tbl.stack): всяка клетка получава етикет от заглавието на колоната.
function stackTables(root) {
  root.querySelectorAll("table.tbl:not(.stack)").forEach((tb) => {
    const heads = [...tb.querySelectorAll("thead th")].map((th) => th.textContent.trim());
    if (!heads.length) return;
    tb.querySelectorAll("tbody tr").forEach((tr) => [...tr.children].forEach((td, i) => { if (heads[i]) td.dataset.label = heads[i]; }));
    tb.classList.add("stack");
  });
}

export function renderPlan(plan, root, { keepView = false } = {}) {
  const prevTab = keepView ? document.querySelector("#main-tabs [aria-selected=true]")?.dataset.tab : null;
  const prevFilter = keepView ? document.getElementById("day-filter")?.value : null;
  const scrollY = window.scrollY;
  state = { plan, dayFrom: 1, dayTo: plan.days.length, kinds: new Set(), foodMode: "all" };
  // Номер на точката в ЦЯЛОТО пътуване (показва се като малък номер в програмата и в изскачащия прозорец на картата).
  let seq = 0;
  plan.days.forEach((d) => d.items.forEach((it) => { it.seq = hasPos(it) ? ++seq : null; }));
  const f = plan.form;
  const total = plan.days.flatMap((d) => d.items).reduce((s, i) => s + (i.priceEur || 0), 0);
  const codes = [...new Set(plan.countries.map((c) => c.code))];
  const totalCode = codes.length === 1 ? codes[0] : null;
  const statuses = (x) => Object.keys(STATUS_BG).filter((k) => x[k]).map((k) => t(STATUS_BG[k]));
  root.hidden = false;
  root.innerHTML = `
    <div class="card">
      <div class="res-head">
        <h2>${esc(plan.countries.map((c) => c.name).join(", "))}</h2>
        <span class="badge-src">${plan.source === "ai" ? `✦ ${esc(t("AI маршрут"))}` : esc(t("Маршрут от онлайн данни"))}${plan.aiFill?.filled ? ` + ✦ AI` : ""}</span>
      </div>
      <div class="overview">
        <div><strong>${esc(t("Тръгване от"))}</strong>${esc(f.origin)}</div>
        <div><strong>${esc(t("Дати"))}</strong>${fmtDate(f.start)} – ${fmtDate(f.end)}${f.flex ? ` (±${f.flex})` : ""}</div>
        <div><strong>${esc(t("Пътници"))}</strong>${f.travellers.length} · ${f.travellers.map((x) => `${x.age ?? "?"}${statuses(x).length ? ` (${esc(statuses(x).join(", "))})` : ""}`).join(", ")}</div>
        <div><strong>${esc(t("Маршрут"))}</strong>${esc((plan.stops || []).map((s) => `${s.city.name} (${t("{n} д.", { n: s.days })})`).join(" → ") || "—")}</div>
        <div><strong>${esc(t("Ориентировъчно на човек*"))}</strong>${money(total, totalCode)}</div>
      </div>
      <p class="note">* ${esc(t("Сума на известните цени (вход, храна, настаняване, гориво{extra}).", { extra: plan.source === "ai" ? t(", полети и транспорт по данни от AI") : "" }))} ${plan.source === "live" ? esc(t("Самолетните билети са ОЦЕНКА по разстояние и клас (точната цена — в линковете). Старите цени са преизчислени с инфлацията (Световна банка).")) : ""}
        ${esc(t("Цените са първо във валутата на дестинацията ({dest}), след това във вашата ({home}). Валутни курсове: {date}.", { dest: codes.map((c) => CURR.byCountry[c] || "?").join(", "), home: CURR.home, date: FX.date || "—" }))}</p>
      ${aiFillNotice(plan)}
      ${qualityNotice(plan)}
      ${plan.cached ? `<p class="note">♻ ${esc(t("AI маршрутът е взет от кеша (същата заявка в последните 24 ч) — без нови разходи."))}</p>` : ""}
      ${plan.compliance?.length ? `<div class="notice"><b>${esc(t("Несъответствия с вашите изисквания"))}</b> ${esc(t("(останали след автоматичната корекция на AI отговора):"))}<ul>${plan.compliance.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></div>` : plan.source === "ai" && plan.complianceFixed ? `<p class="note">✔ ${esc(t("AI маршрутът е проверен спрямо всички ваши параметри"))}${plan.complianceFixed > 0 ? ` ${esc(t("(автоматично коригирани несъответствия: {n})", { n: plan.complianceFixed }))}` : ""}.</p>` : ""}
      ${verifySummary(plan)}
      ${plan.summary ? `<p>${esc(plan.summary)}</p>` : ""}
      ${plan.warnings?.length ? `<details class="note"><summary>${esc(t("Някои източници не отговориха ({n})", { n: plan.warnings.length }))}</summary><ul>${plan.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></details>` : ""}
      <div class="actions"><button type="button" class="btn btn-secondary" id="ics-btn">📅 ${esc(t("Календар (.ics)"))}</button><button type="button" class="btn btn-secondary" id="fin-btn">💶 ${esc(t("Финансов отчет по дни"))}</button><button type="button" class="btn btn-secondary" onclick="window.print()">🖨 ${esc(t("Печат / PDF"))}</button></div>
    </div>
    <div class="card">
      <div class="tabs" role="tablist" id="main-tabs">
        ${[["program", "Програма и карта"], ["visa", "Визи и документи"], ["flights", "Полети"], ["transport", "Транспорт"], ["stays", "Настаняване"], ["food", "Храна"], ["sights", "Забележителности"], ["guides", "Гидове и други маршрути"], ["info", "Полезно"]]
          .map(([k, l], i) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${i === 0}">${esc(t(l))}</button>`).join("")}
      </div>
      <div class="tab-panel" data-panel="program">${programPanel()}</div>
      <div class="tab-panel" data-panel="visa" hidden>${visaPanel(plan)}</div>
      <div class="tab-panel" data-panel="flights" hidden>${flightsPanel(plan)}</div>
      <div class="tab-panel" data-panel="transport" hidden>${transportPanel(plan)}</div>
      <div class="tab-panel" data-panel="stays" hidden>${staysPanel(plan)}</div>
      <div class="tab-panel" data-panel="food" hidden><div id="food-body"></div></div>
      <div class="tab-panel" data-panel="sights" hidden>${sightsFilter()}<div id="sights-body"></div></div>
      <div class="tab-panel" data-panel="guides" hidden>${guidesPanel(plan)}</div>
      <div class="tab-panel" data-panel="info" hidden>${infoPanel(plan)}</div>
    </div>
    <dialog id="more-dialog" class="modal"></dialog>`;

  $("main-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-tab]");
    if (!b) return;
    $("main-tabs").querySelectorAll("button").forEach((x) => x.setAttribute("aria-selected", x === b));
    root.querySelectorAll(".tab-panel[data-panel]").forEach((p) => { p.hidden = p.dataset.panel !== b.dataset.tab; });
    if (b.dataset.tab === "program") refreshProgram();
    hydratePics(root);
  });
  $("day-filter").addEventListener("change", (e) => {
    const [a, b] = e.target.value.split("-").map(Number);
    state.dayFrom = a; state.dayTo = b || a;
    refreshProgram(); refreshFood();
  });
  root.querySelectorAll("[data-kind]").forEach((c) => c.addEventListener("change", () => {
    state.kinds = new Set([...root.querySelectorAll("[data-kind]:checked")].map((x) => x.dataset.kind));
    refreshSights();
  }));
  root.addEventListener("click", (e) => {
    const more = e.target.closest("[data-more]");
    if (more) openMore(JSON.parse(decodeURIComponent(more.dataset.more)), $("more-dialog"));
    if (e.target.closest("#results > .card [data-ai-run]")) window.dispatchEvent(new CustomEvent("wl-run-ai"));
    const go = e.target.closest("#results > .card [data-goto]");
    if (go) gotoTab(go.dataset.goto);
  });
  $("ics-btn").addEventListener("click", () => downloadIcs(plan));
  $("fin-btn").addEventListener("click", () => financeReport(plan));
  if (prevFilter && [...$("day-filter").options].some((o) => o.value === prevFilter)) {
    $("day-filter").value = prevFilter;
    const [a, b] = prevFilter.split("-").map(Number);
    state.dayFrom = a; state.dayTo = b || a;
  }
  refreshProgram(); refreshFood(); refreshSights();
  hydratePics(root);
  stackTables(root);
  if (!root._stackObs) { root._stackObs = new MutationObserver(() => stackTables(root)); root._stackObs.observe(root, { childList: true, subtree: true }); }
  if (keepView) {
    if (prevTab && prevTab !== "program") document.querySelector(`#main-tabs [data-tab="${prevTab}"]`)?.click();
    window.scrollTo(0, scrollY);
    return;
  }
  root.scrollIntoView({ behavior: "smooth" });
}

function gotoTab(tab) {
  document.querySelector(`#main-tabs [data-tab="${tab}"]`)?.click();
  document.querySelector(`[data-panel="${tab}"]`)?.scrollIntoView({ behavior: "smooth" });
}

// ---- непълни онлайн данни: AI ги допълва автоматично; по желание — целият маршрут с AI ----
const weak = (plan) => plan.source === "live" ? plan.countries.filter((c) => c.quality && !c.quality.ok) : [];

function aiFillNotice(plan) {
  const a = plan.aiFill;
  if (!a?.gaps) return "";
  if (a.running) return `<div class="notice">⏳ <b>${esc(t("Онлайн данните са непълни на {n} места.", { n: a.gaps }))}</b> ${esc(t("AI ги допълва автоматично и след това ги проверява онлайн — резултатите ще се появят тук."))}</div>`;
  return "";
}

function qualityNotice(plan) {
  const list = weak(plan);
  if (!list.length || plan.aiFill?.running) return "";
  return `<div class="notice"><b>${esc(t("Непълни онлайн данни: {names}", { names: list.map((c) => c.name).join(", ") }))}</b> (${esc(t("липсват: {list}", { list: [...new Set(list.flatMap((c) => c.quality.missing))].join(", ") }))}).
    ${esc(t("Липсващото е допълнено с AI, където е възможно. За изцяло нов маршрут, създаден от AI с търсене в интернет:"))}${altButtons()}</div>`;
}

const altButtons = () => `<div class="actions"><button type="button" class="btn btn-accent" data-ai-run>✦ ${esc(t("Генерирай с AI"))}</button><button type="button" class="btn btn-secondary" data-goto="guides">${esc(t("Маршрути на пътешественици (форуми)"))}</button></div>`;

function altBlock(plan, code, what) {
  const c = plan.countries.find((x) => x.code === code);
  return `<div class="notice alt"><b>${esc(t("Недостатъчно данни за {what}", { what }))}${c ? ` (${esc(c.name)})` : ""}.</b> ${esc(t("Алтернативи:"))}
    <ol><li>${esc(t("AI маршрут с уеб търсене —"))} <button type="button" class="btn-link" data-ai-run>${esc(t("генерирай"))}</button></li>
    <li>${esc(t("Опит на хора, които са били там:"))} ${(c?.reports || []).slice(0, 4).map((l) => ext(l.url, l.label)).join(" · ")}</li></ol></div>`;
}

const moreAttr = (it) => `data-more="${encodeURIComponent(JSON.stringify({ title: it.title, name: it.name, place: it.place, wikidata: it.wikidata, image: it.image, url: it.url, desc: it.desc }))}"`;
// Само снимки от официални сайтове / уеб търсене — без Wikimedia Commons.
const imgUrl = (image) => image && /^https?:/.test(image) && !isWikimedia(image) ? image : "";
const cleanTitle = (it) => it.name || String(it.title || "").replace(/^[^:]{2,24}:\s+/, "").replace(/\s*\([^)]*\)$/, "");

function programPanel() {
  const { plan } = state;
  const opts = [`<option value="1-${plan.days.length}">${esc(t("Всички дни (1–{n})", { n: plan.days.length }))}</option>`];
  for (const s of plan.stops || []) {
    const a = plan.days.findIndex((d) => d.city === s.city.name) + 1;
    const cnt = plan.days.filter((d) => d.city === s.city.name).length;
    if (a > 0 && cnt > 1) opts.push(`<option value="${a}-${a + cnt - 1}">${esc(t("Дни {a}–{b} ({city})", { a, b: a + cnt - 1, city: s.city.name }))}</option>`);
  }
  plan.days.forEach((d) => opts.push(`<option value="${d.n}">${esc(t("Ден {n}", { n: d.n }))} · ${fmtDate(d.date)} · ${esc(d.city)}</option>`));
  return `<label>${esc(t("Филтър по дни"))} <select id="day-filter">${opts.join("")}</select></label>
    <div id="map" class="map" aria-label="${esc(t("Карта на маршрута"))}"></div>
    <p class="note">${esc(t("Точките са номерирани от 1 за избраните дни — същият номер стои до всяка точка в програмата (малкият номер под него е поредният в цялото пътуване). Пунктирът показва маршрута за всеки ден. Натиснете точка → „Повече“ за снимки и видео."))}</p>
    <div id="program-body"></div>`;
}

function filteredDays() {
  return state.plan.days.filter((d) => d.n >= state.dayFrom && d.n <= state.dayTo);
}

function priceHtml(it, code) {
  const parts = [];
  const inflated = it.priceOld != null && it.priceYear;
  if (it.priceEur != null || it.priceObj) {
    parts.push(`<b>${inflated ? "≈ " : ""}${money(it.priceEur, code, inflated ? null : it.priceObj)}</b>${inflated ? ` ${esc(t("днес"))}` : ""}${it.kind === "stay" ? ` ${esc(t("на човек за престоя"))}` : ""}`);
  }
  if (inflated) {
    const pct = Math.round((it.priceEur / it.priceOld - 1) * 100);
    parts.push(`<span class="old-price">${esc(t("цена от {y} г.:", { y: it.priceYear }))} ${money(it.priceOld, code, it.priceObj)}${pct > 0 ? esc(t(", +{p}% инфлация до {y} г.", { p: pct, y: THIS_YEAR })) : ""}</span>`);
  } else if (it.priceObj && it.priceYear) parts.push(`<span class="note">${esc(t("цена от {y} г.", { y: it.priceYear }))}</span>`);
  else if (it.priceObj && !it.priceYear && it.kind !== "stay") parts.push(`<span class="note">${esc(t("година на цената: неизвестна"))}</span>`);
  if (it.estimated) parts.push(`<span class="note">${esc(t("ориентировъчно"))}</span>`);
  else if (it.priceText) parts.push(`<small>${esc(locText(it.priceText))}</small>`);
  return parts.length ? `<div class="price">💶 ${parts.join(" · ")}</div>` : "";
}

// Статус на полета в програмата — същите данни като в „Полети“ + онлайн проверката по линиите на летищата.
function routeCheckHtml(rc) {
  if (!rc) return "";
  if (rc.status === "ok") return `<div class="vf vf-ok">✓ ${esc(t("Авиокомпанията лети по тази линия (таблици с линии на летищата, Уикипедия)."))}</div>`;
  if (rc.status === "other") {
    const bad = rc.legs.filter((l) => l.status !== "ok");
    return `<div class="vf vf-miss">⚠ ${esc(t("Не е потвърдено онлайн — проверете полета преди резервация."))}${bad.map((l) => `<br><small>${esc(l.from)} → ${esc(l.to)}: ${l.airlines?.length
      ? `${esc(t("по тази линия летят:"))} ${l.airlines.map((a) => ext(a.url, a.name)).join(", ")}`
      : esc(t("няма директна линия в таблиците на летището"))}</small>`).join("")}</div>`;
  }
  return `<div class="vf vf-miss">${esc(t("Линията не може да се провери онлайн — проверете в търсачките."))}</div>`;
}
function flightStatusHtml(it) {
  if (it.flightStatus === "none") return `<div class="vf vf-closed">⚠ ${esc(t("Не е намерен полет за тази отсечка — не е показан измислен полет."))}</div>`;
  if (it.flightStatus === "unlisted") return `<div class="vf vf-miss">⚠ ${esc(t("Този полет го няма в списъка с полети — не е потвърден."))}</div>`;
  if (it.flightStatus === "direct") return `<div class="vf vf-ok">✓ ${esc(t("Директна линия — потвърдена от таблиците с линии на летищата (Уикипедия)."))}</div>`;
  if (it.flightStatus === "connection") return it.seg ? "" : `<div class="vf vf-ok">✓ ${esc(t("Връзка с прекачване — двете линии са потвърдени от таблиците на летищата (Уикипедия)."))}</div>`;
  if (it.flightStatus === "ai") return it.seg ? "" : routeCheckHtml(it.opt?.routeCheck);
  return "";
}

function seqHtml(it) {
  if (!it.seq) return "";
  const local = it.lseq ?? it.seq;
  return `<span class="seq-box"><span class="seq" title="${esc(t("Номер на картата"))}">${local}</span>${local !== it.seq ? `<span class="seq-all" title="${esc(t("Пореден номер в цялото пътуване"))}">${esc(t("№ {n} общо", { n: it.seq }))}</span>` : ""}</span>`;
}

function itemHtml(it, code, city) {
  const pics = ["sight", "stay", "food"].includes(it.kind) && !it.free && !it.logistic ? picsHtml(`${it.nameLocal || cleanTitle(it)} ${city}`, 2, imgUrl(it.image), it.url) : "";
  return `<div class="slot kind-${it.kind}"><time>${seqHtml(it)}${fmtTime(it.time)}${it.time >= 1440 ? "<sup>+1</sup>" : ""}${it.end ? `<br><small>${fmtTime(it.end)}${it.end >= 1440 ? "<sup>+1</sup>" : ""}</small>` : ""}</time>
    <div>
      ${it.move ? `<div class="move">↳ ${esc(t("{min} мин {mode} ({km} км)", { min: it.move.min, mode: it.move.mode, km: it.move.km }))} · ${ext(it.move.url, t("маршрут"))}</div>` : ""}
      <span class="tag">${esc(t(KIND_BG[it.kind] || it.kind))}</span>${it.fromAI ? '<span class="tag ai" title="AI">✦ AI</span>' : ""}<b>${esc(it.title)}</b>${it.sightKind ? ` <small class="note">${esc(t(SIGHT_KIND_BG[it.sightKind] || ""))}</small>` : ""}
      ${pics ? `<div class="slot-pics">${pics}</div>` : ""}
      ${it.place ? `<div class="note">📍 ${esc(it.place)}</div>` : ""}
      ${it.kind === "flight" ? flightStatusHtml(it) : ""}
      ${it.hours ? `<div class="note">🕘 ${esc(locText(it.hours))}</div>` : ""}
      ${priceHtml(it, code)}
      ${it.verify ? verifyHtml(it, it.nameLocal || cleanTitle(it), city, it.kind, state.plan) : ""}
      ${it.discount?.length ? `<div class="discount">🏷 ${it.discount.map((x) => esc(locText(x))).join("<br>")}</div>` : ""}
      ${it.desc ? `<div class="desc">${esc(it.desc)}</div>` : ""}
      ${it.note ? `<div class="note">${esc(it.note)}</div>` : ""}
      <div class="mini-links">${it.url ? `${ext(it.url, it.kind === "sight" ? t("Официален сайт") : t("Сайт"))} · ` : ""}${(it.links || []).map((l) => ext(l.url, l.label)).join(" · ")}${["sight", "food", "stay"].includes(it.kind) && !it.free && !it.logistic ? ` · <button type="button" class="btn-link" ${moreAttr(it)}>${esc(t("Повече ▸"))}</button>` : ""}${it.kind === "flight" && !it.seg ? `${it.url || it.links?.length ? " · " : ""}<button type="button" class="btn-link" data-goto="flights">${esc(t("Всички варианти в „Полети“ ▸"))}</button>` : ""}</div>
    </div></div>`;
}

function refreshProgram() {
  const days = filteredDays();
  // Номерата на картата и в програмата започват от 1 за избраните дни (целият маршрут, част от него или един ден).
  let n = 0;
  state.plan.days.forEach((d) => d.items.forEach((it) => { it.lseq = null; }));
  days.forEach((d) => d.items.forEach((it) => { if (it.seq) it.lseq = ++n; }));
  $("program-body").innerHTML = days.map((d) => `
    <div class="day">
      <h4>${esc(t("Ден {n}", { n: d.n }))} · ${fmtDate(d.date)} <small>${esc(d.city)}, ${esc(countryName(d.code))}</small></h4>
      ${d.weather ? `<div class="note">${WMO(d.weather.code)} ${Math.round(d.weather.min)}…${Math.round(d.weather.max)} °C, ${esc(t("валежи {mm} мм", { mm: d.weather.rain }))} <i>(${esc(t(WEATHER_KIND[d.weather.kind] || d.weather.kind))})</i></div>` : ""}
      ${d.weatherText ? `<div class="note">🌤 ${esc(d.weatherText)}</div>` : ""}
      ${d.holiday ? `<div class="notice">🎌 ${esc(t("Официален празник: {name} — възможни затворени обекти и магазини.", { name: d.holiday }))}</div>` : ""}
      ${d.items.map((it) => itemHtml(it, d.code, d.city)).join("")}
    </div>`).join("") || `<p class="note">${esc(t("Няма дни в избрания филтър."))}</p>`;
  if (!$("program-body").closest(".tab-panel").hidden) renderMap($("map"), days, (it) => openMore(it, $("more-dialog")));
  hydratePics($("program-body"));
}

function visaPanel(plan) {
  const f = plan.form;
  return plan.countries.map((c) => `
    <div class="visa visa-${c.visa?.level || "warn"}">
      <h3>${esc(countryName(f.passport))} → ${esc(c.name)}</h3>
      <p class="visa-status">${esc(c.visa?.status || "—")}</p>
      <ul>${(c.visa?.notes || []).map((n) => `<li>${esc(n)}</li>`).join("")}</ul>
      ${c.visa?.sources?.length ? `<p><b>${esc(t("Официални източници"))}</b> ${esc(t("(министерства, правителствени сайтове):"))} ${c.visa.sources.map((u) => { try { return ext(u, new URL(u).host.replace(/^www\./, "")); } catch { return ""; } }).join(" · ")}</p>` : ""}
      ${c.visa?.mfa?.length ? `<p><b>${esc(t("Министерства на външните работи:"))}</b></p>${linkList(c.visa.mfa)}` : ""}
      <p class="note">${esc(t("Източник:"))} ${visaSource(plan, c)}</p>
    </div>`).join("") + `<p class="note">${esc(t("Визовият режим се променя — преди заминаване потвърдете в сайта на посолството или Министерството на външните работи."))}</p>
    ${linkList([f.passport === "BG" ? { label: t("МВнР: Пътувания в чужбина"), url: "https://www.mfa.bg/bg/situation-centre/travel" } : null, { label: "IATA Travel Centre", url: "https://www.iatatravelcentre.com/" }, { label: t("Passport Index (алтернативен източник)"), url: `https://www.passportindex.org/comparebyPassport.php?p1=${f.passport.toLowerCase()}` }])}`;
}

function visaSource(plan, c) {
  const v = c.visa || {};
  if (plan.source === "ai") return esc(t("AI с уеб търсене (проверете в официалните източници)."));
  if (v.source === "wikipedia") return `${esc(t("Уикипедия"))} – ${ext(v.page, "„Visa requirements for … citizens“")} (${esc(t("обновена {d}", { d: v.updated || "—" }))}), ${esc(t("в оригинал:"))} „${esc(v.original)}“. ${LANG === "en" ? "" : esc(t("Бележките са машинно преведени."))}`;
  if (v.source === "passportindex") return esc(t("Passport Index (алтернативен източник, отворени данни{upd}) — Уикипедия не отговори.", { upd: v.updated ? t(", обновен {d}", { d: v.updated }) : "" }));
  return esc(t("Правила на ЕС за свободно движение."));
}

function airportList(list) {
  return (list || []).map((a) => `${esc(a.name)} (<b>${esc(a.iata)}</b>)${a.dist ? ` – ${esc(t("{km} км от града", { km: Math.round(a.dist) }))}` : ""}`).join("<br>") || "—";
}
const hmin = (m) => t("{h} ч {m} мин", { h: Math.floor(m / 60), m: m % 60 });

function flightsPanel(plan) {
  const f = plan.form;
  if (!plan.flights?.length) return `<p>${esc(t("Не са нужни полети — разстоянията са подходящи за наземен транспорт (вижте „Транспорт“)."))}</p>`;
  const dirBg = { out: "Отиване", between: "Междинен полет", back: "Връщане" };
  return `${plan.ageWarnings?.length ? `<div class="notice"><b>${esc(t("Възраст и авиокомпании:"))}</b><ul>${plan.ageWarnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>` : ""}
    <p class="note">${esc(t("Ценови клас:"))} <b>${esc(tierLabel(f.budget))}</b>${f.flex ? esc(t(", гъвкави дати ±{n} дни", { n: f.flex })) : ""}. ${esc(t("Авиокомпаниите са подредени според избрания клас."))}</p>` +
    plan.flights.map((fl) => `
    <div class="leg">
      <h3>${esc(t(dirBg[fl.dir] || "Полет"))} · ${fmtDate(fl.date)}</h3>
      <div class="overview">
        <div><strong>${esc(t("Летища на тръгване"))}</strong>${airportList(fl.fromAirports)}</div>
        <div><strong>${esc(t("Летища на пристигане"))}</strong>${airportList(fl.toAirports)}</div>
        <div><strong>${esc(t("Разстояние / време"))}</strong>${fl.km ? `${fl.km} ${esc(t("км"))}, ≈ ${esc(hmin(fl.estMinutes))}${fl.via ? ` ${esc(t("(с прекачване в {iata})", { iata: fl.via.iata }))}` : ""}` : "—"}</div>
        ${fl.priceEst ? `<div><strong>${esc(t("Цена (оценка)"))}</strong>≈ ${money(fl.priceEst, fl.code)} ${esc(t("на човек"))}<br><small class="note">${esc(t("по разстояние и клас „{tier}“ — точната цена е в линковете", { tier: tierLabel(f.budget) }))}</small></div>` : ""}
      </div>
      ${connectionsHtml(fl, f)}
      ${fl.options?.length ? `<table class="tbl"><thead><tr><th>${esc(t("Авиокомпания"))}</th><th>${esc(t("Полет"))}</th><th>${esc(t("Излита"))}</th><th>${esc(t("Каца"))}</th><th>${esc(t("Цена"))}</th><th></th></tr></thead><tbody>
        ${fl.options.map((o) => `${o.segments?.length > 1 ? `<tr><td colspan="6">${segsTable(o.segments.map((sg) => ({ from: sg.from_iata, to: sg.to_iata, fromName: sg.from_airport, toName: sg.to_airport, date: sg.dep_date || fl.date, dep: toMinsSafe(sg.dep), arr: toMinsSafe(sg.arr) + (sg.arr_date && sg.dep_date && sg.arr_date > sg.dep_date ? 1440 : 0), airlines: [{ name: `${sg.airline || ""} ${sg.flight_no || ""}`.trim(), url: o.url }] })), fl.code)}</td></tr>` : ""}<tr><td>${esc(o.airline)}</td><td>${esc(o.flight_no || "")}</td><td>${esc(o.dep || "")}</td><td>${esc(o.arr || "")}</td><td>${priceCell(o, fl.code, fl.links)}</td><td>${ext(o.url, t("резервация"))}</td></tr>${o.notes ? `<tr><td colspan="6" class="note">${esc(o.notes)}</td></tr>` : ""}${o.routeCheck ? `<tr><td colspan="6">${routeCheckHtml(o.routeCheck)}</td></tr>` : ""}`).join("")}
        </tbody></table>` : ""}
      ${fl.airlines?.length && !(fl.connections?.length && !fl.routeAware) ? `<h4>${esc(fl.routeAware ? t("Авиокомпании по тази линия{from} (по данни от Уикипедия)", { from: fl.viaAirport ? t(" от {iata}", { iata: fl.viaAirport.iata }) : "" }) : t("Авиокомпании (общ списък — няма данни за линията)"))}</h4>
        <ul class="links">${fl.airlines.map((a) => `<li><a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.name)}</a> <small>${esc(a.lowCost ? t("нискотарифна") : t("традиционна"))}${a.seasonal ? esc(t(", сезонна")) : ""}</small></li>`).join("")}</ul>` : ""}
      ${nationalAirlinesHtml(plan, fl)}
      <h4>${esc(t("Актуални цени и часове (с попълнени параметри)"))}</h4>${linkList(fl.links || [])}
      ${fl.returnLinks ? `<h4>${esc(t("Билет отиване–връщане"))}</h4>${linkList(fl.returnLinks)}` : ""}
    </div>`).join("");
}

const dayShift = (m) => (m >= 1440 ? ` <sup>+${Math.floor(m / 1440)}</sup>` : "");
function segsTable(segs) {
  return `<table class="tbl"><thead><tr><th>${esc(t("Отсечка"))}</th><th>${esc(t("Дата"))}</th><th>${esc(t("Излита"))}</th><th>${esc(t("Каца"))}</th><th>${esc(t("Време"))}</th><th>${esc(t("Авиокомпании (официални сайтове)"))}</th></tr></thead><tbody>
    ${segs.map((sg) => `<tr><td><b>${esc(sg.from)} → ${esc(sg.to)}</b><br><small>${esc(sg.fromName || "")} → ${esc(sg.toName || "")}</small></td><td>${fmtDate(sg.date)}</td><td>${fmtTime(sg.dep)}</td><td>${fmtTime(sg.arr)}${dayShift(sg.arr - Math.floor(sg.dep / 1440) * 1440)}</td>
      <td>${sg.min ? `≈ ${esc(hmin(sg.min))}` : ""}</td><td>${(sg.airlines || []).map((a) => `${ext(a.url, a.name)}${a.lowCost ? ` <small>${esc(t("нискотарифна"))}</small>` : ""}`).join(", ") || "—"}</td></tr>`).join("")}</tbody></table>`;
}
function connectionsHtml(fl, f) {
  if (!fl.connections?.length && fl.routeAware === undefined && !fl.options?.length) return `<div class="vf vf-closed">⚠ ${esc(t("Не е намерен конкретен проверим полет за тази дата — затова не е показан полет. Проверете в търсачките по-долу."))}</div>`;
  if (!fl.connections?.length) return fl.routeAware === false && fl.fromAirports?.length ? `<div class="vf vf-closed">⚠ ${esc(t("Не е намерен директен полет, нито връзка през голямо летище-хъб — вижте търсачките по-долу."))}</div>` : "";
  return `<div class="notice"><b>${esc(t("Няма директен полет — варианти с прекачване"))}</b> ${esc(t("(по таблиците с линии на летищата в Уикипедия; {order}). Часовете са примерни, по местно време на всяко летище.", { order: f.budget === "budget" ? t("най-евтините първо") : t("най-кратките първо") }))}</div>` +
    fl.connections.map((c, i) => `<div class="conn${i === 0 ? " main" : ""}"><h4>${i === 0 ? `<span class="badge">${esc(t("в програмата"))}</span> ` : ""}${esc(t("Вариант {n}: през {hub} ({iata})", { n: i + 1, hub: c.hub.name, iata: c.hub.iata }))}</h4>
      ${segsTable(c.segs)}
      <p>${esc(t("Прекачване ≈ {lay} · общо ≈ {total}, {km} км", { lay: hmin(c.layover), total: hmin(c.minutes), km: c.km }))} · <b>≈ ${money(c.priceEst, fl.code)}</b> ${esc(t("на човек"))} <small class="note">${esc(t("(оценка)"))}</small></p>
      ${linkList(c.links)}</div>`).join("");
}

function nationalAirlinesHtml(plan, fl) {
  const c = plan.countries.find((x) => x.code === fl.code);
  if (!c?.airlines?.length) return "";
  return `<h4>${esc(t("Авиокомпании на {country} — официални сайтове (често с по-добри цени и вътрешни полети)", { country: c.name }))}</h4>
    <ul class="links">${[...c.airlines].sort((a, b) => plan.form.budget === "budget" ? b.lowCost - a.lowCost : plan.form.budget === "lux" ? a.lowCost - b.lowCost : 0).map((a) => `<li><a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.name)}</a>${a.iata ? ` <small>${esc(a.iata)}</small>` : ""}${a.lowCost ? ` <small>${esc(t("нискотарифна"))}</small>` : ""}</li>`).join("")}</ul>`;
}

// Препратки за цени на горивата: fuel-prices.eu само за ЕС/съседите; извън ЕС — GlobalPetrolPrices и националните източници.
const FUEL_PRICES_EU = new Set([...EU_EEA_CH, "GB", "UA"]);
const FUEL_NAME = { petrol: "бензин", diesel: "дизел", lpg: "газ (LPG)", cng: "метан (CNG)" };
const fuelName = (type) => t(FUEL_NAME[type] || FUEL_NAME.petrol);
function fuelRefs(code, type = "petrol") {
  const en = enCountry(code);
  const gppName = ({ TR: "Turkey", US: "USA", RU: "Russia", KR: "South_Korea", CZ: "Czech_Republic", HK: "Hong_Kong", MO: "Macau" })[code] || en.replace(/\s*\(.*\)/, "").replace(/ /g, "_");
  const L = [];
  if (FUEL_PRICES_EU.has(code)) L.push({ label: `fuel-prices.eu – ${countryName(code)}`, url: `https://www.fuel-prices.eu/${en.replace(/ /g, "-")}/` });
  else L.push({ label: `GlobalPetrolPrices – ${countryName(code)}`, url: `https://www.globalpetrolprices.com/${gppName}/gasoline_prices/` });
  if (type === "lpg") L.push({ label: `GlobalPetrolPrices LPG – ${countryName(code)}`, url: `https://www.globalpetrolprices.com/${gppName}/lpg_prices/` });
  if (type === "cng") {
    L.push({ label: "CNG Europe", url: "https://cngeurope.com/" });
    if (code === "DE" || code === "AT") L.push({ label: "gibgas.de", url: "https://www.gibgas.de/" });
    if (code === "IT") L.push({ label: "MIMIT – Osservaprezzi", url: "https://carburanti.mise.gov.it/ospzSearch/home" });
  }
  if (code === "BG") L.push({ label: "Fuelo.net", url: "https://bg.fuelo.net/" });
  if (code === "FR") L.push({ label: "prix-carburants.gouv.fr", url: "https://www.prix-carburants.gouv.fr/" });
  if (code === "DE") L.push({ label: "ADAC / MTS-K", url: "https://www.adac.de/verkehr/tanken-kraftstoff-antrieb/kraftstoffpreise/" });
  if (code === "US") L.push({ label: "GasBuddy", url: "https://www.gasbuddy.com/" });
  if (code === "TR") L.push({ label: "EPDK", url: "https://www.epdk.gov.tr/" });
  return L;
}

function fuelBox(plan) {
  const f = plan.form;
  if (f.transport === "public") return "";
  const type = f.car?.fuelType || "petrol", spec = fuelSpec(type), u = t(spec.unit);
  const codes = [...new Set(plan.countries.map((c) => c.code))];
  const cell = (v, c, unit = t("л"), est = false) => (v != null ? `${est ? "≈ " : ""}${money(v, c)}/${esc(unit)}${est ? "*" : ""}` : "—");
  // LPG/CNG: допълнителна колона; ако няма публикувана цена — оценка спрямо бензина (отбелязана с *)
  const extra = (p) => {
    if (!spec.ratio || !p) return "";
    if (type === "lpg" && p.lpg != null) return cell(p.lpg, p.code);
    return p.petrol != null ? cell(p.petrol * spec.ratio, p.code, u, true) : "—";
  };
  let anyEst = false;
  const rows = codes.map((c) => {
    const p = plan.fuel?.[c] ? { ...plan.fuel[c], code: c } : null;
    if (spec.ratio && p && !(type === "lpg" && p.lpg != null) && p.petrol != null) anyEst = true;
    return `<tr><td><b>${esc(countryName(c))}</b></td><td>${cell(p?.petrol, c)}</td><td>${cell(p?.diesel, c)}</td>${spec.ratio ? `<td>${p ? extra(p) : "—"}</td>` : ""}
      <td><small>${p ? `${esc(p.source || "")}${p.date ? `, ${esc(p.date)}` : ""}${type === "lpg" && p.lpgSource && p.lpgSource !== p.source ? `; LPG: ${esc(p.lpgSource)}${p.lpgDate ? `, ${esc(p.lpgDate)}` : ""}` : ""}` : esc(t("няма актуални данни"))}</small></td>
      <td>${fuelRefs(c, type).map((l) => ext(l.url, l.label)).join("<br>")}</td></tr>`;
  }).join("");
  const head = type === "lpg" ? "LPG" : "CNG";
  return `<div class="fuel-box"><h3>⛽ ${esc(t("Актуални цени на горивата по маршрута"))}</h3>
    <table class="tbl"><thead><tr><th>${esc(t("Държава"))}</th><th>${esc(t("Бензин"))}</th><th>${esc(t("Дизел"))}</th>${spec.ratio ? `<th>${head}</th>` : ""}<th>${esc(t("Източник"))}</th><th>${esc(t("Проверка"))}</th></tr></thead><tbody>${rows}</tbody></table>
    ${anyEst ? `<p class="note">* ${esc(t("Няма публикувана актуална цена за {fuel} — оценка: {r}% от актуалната цена на бензина в държавата. Проверете по линковете.", { fuel: fuelName(type), r: Math.round(spec.ratio * 100) }))}</p>` : ""}
    <p class="note">${esc(f.car?.fuel ? t("В сметките е използвана въведената от вас цена: {p} €/{u}.", { p: f.car.fuel, u }) : t("В сметките е използвана средната актуална цена в държавите на всяка отсечка ({type}).", { type: fuelName(type) }))}</p></div>`;
}

function transportPanel(plan) {
  const f = plan.form;
  const tips = ticketTips(f);
  let html = tips.length ? `<div class="notice"><b>${esc(t("Най-евтини билети за вас:"))}</b><ul>${tips.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "";
  html += fuelBox(plan);
  if (!plan.transfers?.length) html += `<p>${esc(t("Няма преходи между градове с наземен транспорт."))}</p>`;
  html += (plan.transfers || []).map((tr) => `
    <div class="leg">
      <h3>${esc(tr.from)} → ${esc(tr.to)} · ${fmtDate(tr.date)}${tr.km ? ` <small>${esc(t("({km} км по права линия)", { km: tr.km }))}</small>` : ""}</h3>
      ${tr.transit?.length ? `<table class="tbl"><thead><tr><th>${esc(t("Тръгва"))}</th><th>${esc(t("Пристига"))}</th><th>${esc(t("Време"))}</th><th>${esc(t("Превоз"))}</th><th>${esc(t("Билети"))}</th></tr></thead><tbody>
        ${tr.transit.map((o) => `<tr><td>${hm(o.start)}</td><td>${hm(o.end)}</td><td>${fmtDur(o.duration)}${o.transfers ? `, ${esc(t("{n} прекачв.", { n: o.transfers }))}` : ""}</td>
          <td>${o.legs.map((l) => `${esc(modeBg(l.mode))} ${esc(l.route)} <small>${esc(l.from || "")} → ${esc(l.to || "")} (${esc(l.agency)})</small>`).join("<br>")}</td>
          <td>${o.legs.filter((l) => l.fareUrl || l.agencyUrl).map((l) => ext(l.fareUrl || l.agencyUrl, l.agency || t("билети"))).join("<br>") || "—"}</td></tr>`).join("")}
        </tbody></table><p class="note">${esc(t("Разписание на живо от Transitous (отворени данни)"))}${tr.transit.sampleDate ? esc(t(". Разписанието за {d} още не е публикувано — показано е примерно за {s} (същия ден от седмицата)", { d: fmtDate(tr.date), s: fmtDate(tr.transit.sampleDate) })) : ""}.</p>` : tr.transit && plan.source === "live" && !tr.options?.length ? altBlock(plan, tr.code, t("разписанията {a} → {b}", { a: tr.from, b: tr.to })) : ""}
      ${tr.scheduleCheck ? verifyHtml(tr.scheduleCheck, `${tr.from} → ${tr.to}`, tr.to, "transit", plan) : ""}
      ${tr.localLinks?.length ? `<h4>${esc(t("Местни източници за разписания и цени"))}</h4>${linkList(tr.localLinks)}` : ""}
      ${tr.options?.length ? `<table class="tbl"><thead><tr><th>${esc(t("Вид"))}</th><th>${esc(t("Превозвач"))}</th><th>${esc(t("Тръгва"))}</th><th>${esc(t("Пристига"))}</th><th>${esc(t("Цена"))}</th><th>${esc(t("Билет"))}</th></tr></thead><tbody>
        ${tr.options.map((o) => `<tr><td>${o.fromAI ? "✦ " : ""}${esc(o.mode)}</td><td>${esc(o.operator || "")}</td><td>${esc(o.dep || "")}</td><td>${esc(o.arr || "")}</td><td>${priceCell(o, tr.code, [...(tr.localLinks || []), ...(tr.transitLinks || [])])}</td><td>${esc(o.ticket || "")} ${ext(o.url, t("купи"))}</td></tr>`).join("")}</tbody></table>` : ""}
      ${tr.transitLinks ? `<h4>${esc(t("Международни търсачки"))}</h4>${linkList(tr.transitLinks)}` : ""}
      ${tr.car && f.transport !== "public" ? carHtml(tr.car, f, tr.code) : ""}
    </div>`).join("");
  if (f.transport !== "public") {
    const noDrive = plan.countries.filter((c) => DRIVE_WARN[c.code]);
    html += noDrive.map((c) => `<div class="notice">🚗 <b>${esc(c.name)}:</b> ${esc(t(DRIVE_WARN[c.code]))}</div>`).join("");
    html += `<h3>${esc(t("Кола под наем"))}</h3>${linkList(plan.carLinks || [])}`;
  }
  return html;
}

function carHtml(c, f, code) {
  const type = c.fuelType || f.car?.fuelType || "petrol", spec = fuelSpec(type), u = t(spec.unit);
  const price = c.fuelPrice ?? f.car?.fuel ?? spec.fallback;
  const cons = c.cons ?? f.car?.cons ?? spec.cons, tank = c.tank ?? f.car?.tank ?? spec.tank;
  const fill = c.perFill ?? tank * price;
  const local = CURR.byCountry[code];
  const perL = local && local !== "EUR" && fromEUR(price, local) != null ? ` (≈ ${fmtAmt(fromEUR(price, local), local)}/${u})` : "";
  const src = c.fuelDerived ? t("оценка спрямо актуалната цена на бензина за {list}", { list: (c.fuelInfo || []).map((x) => `${countryName(x.code)} – ${x.source || ""}${x.date ? `, ${x.date}` : ""}`).join("; ") })
    : c.fuelAuto ? t("актуална цена за {list}", { list: (c.fuelInfo || []).map((x) => `${countryName(x.code)} – ${x.source || ""}${x.date ? `, ${x.date}` : ""}`).join("; ") })
    : c.fuelEstimated ? t("ориентировъчна цена — няма актуални данни") : t("въведена от вас");
  return `<div class="car"><h4>🚗 ${esc(t("С кола: {km} км", { km: c.km }))}${c.sec ? `, ${fmtDur(c.sec)}` : c.hours ? `, ${esc(t("{h} ч", { h: c.hours }))}` : ""}</h4>
    <p>${esc(t("Гориво: ≈"))} <b>${esc(c.litres)} ${esc(u)}</b> ${esc(fuelName(type))} × ${price.toFixed(2)} €/${esc(u)}${esc(perL)} = <b>${money(c.cost, code)}</b> ${esc(t("общо"))} <small class="note">(${esc(src)})</small>. ${esc(t("Разход {cons} {u}/100 км{d1}, резервоар {tank} {u}{d2}. Едно пълно зареждане ≈", { cons, tank, u, d1: c.consDefault ? t(" (стандартно)") : "", d2: c.tankDefault ? t(" (стандартно)") : "" }))} ${money(fill, code)}.</p>
    ${c.fuel?.length ? `<p><b>${esc(t("Къде да заредите:"))}</b></p><ol>${c.fuel.map((s) => `<li>${esc(s.name)}${s.brand && s.brand !== s.name ? ` (${esc(s.brand)})` : ""} – ${ext(gmapsSearch(`${s.lat},${s.lon}`), t("на картата"))}${s.price_eur ? ` · ≈ ${money(s.price_eur, code)}` : ` · ${esc(t("≈ {p} при пълно зареждане", { p: money(fill, code) }))}`}</li>`).join("")}</ol>` : ""}
    ${spec.ratio && Array.isArray(c.fuel) && !c.fuel.length ? `<p class="vf-tag">⚠ ${esc(t("По тази отсечка не са намерени станции за {fuel} в OpenStreetMap — проверете предварително къде да заредите.", { fuel: fuelName(type) }))}</p>` : ""}
    ${c.washes?.length ? `<p><b>${esc(t("Автомивка близо до целта:"))}</b> ${c.washes.map((w) => `${esc(w.name)} (${ext(gmapsSearch(`${w.lat},${w.lon}`), t("карта"))})`).join(", ")}</p>` : ""}
    ${c.rental?.length ? `<p><b>${esc(t("Коли под наем:"))}</b> ${c.rental.map((r) => `${esc(r.company)}${r.price_eur_per_day ? ` ≈ ${money(r.price_eur_per_day, code)}/${esc(t("ден"))}` : ""} ${ext(r.url, "»")}`).join(", ")}</p>` : ""}
    ${c.livePrices ? `<p>⛽ <b>${esc(t("Цени на бензиностанциите около целта"))}</b> (${esc(c.livePrices.source)}, ${esc(t("{n} станции", { n: c.livePrices.stations }))}${c.livePrices.date ? `, ${esc(c.livePrices.date)}` : ""}): ${c.livePrices.petrol ? `${esc(t("бензин"))} ≈ ${money(c.livePrices.petrol, code)}/${esc(t("л"))}` : ""}${c.livePrices.diesel ? ` · ${esc(t("дизел"))} ≈ ${money(c.livePrices.diesel, code)}/${esc(t("л"))}` : ""}${c.livePrices.lpg ? ` · LPG ≈ ${money(c.livePrices.lpg, code)}/${esc(t("л"))}` : ""} ${ext(c.livePrices.url, "»")}</p>` : ""}
    <p class="note">${c.fuelSource ? `${esc(t("Бензиностанции: {s}.", { s: c.fuelSource }))} ` : ""}${esc(t("Проверка на цените:"))} ${fuelRefs(code, type).map((l) => ext(l.url, l.label)).join(", ")}.</p></div>`;
}

const toMinsSafe = (s) => { const m = /(\d{1,2}):(\d{2})/.exec(s || ""); return m ? +m[1] * 60 + +m[2] : 0; };
const DRIVE_WARN = {
  CN: "Чужденци НЕ могат да шофират в Китай с международна шофьорска книжка — нужна е временна китайска книжка (издава се на място, напр. на летищата в Пекин/Шанхай/Гуанджоу). Препоръчваме влак/обществен транспорт.",
  JP: "Нужна е международна шофьорска книжка по Женевската конвенция от 1949 г.; движението е от лявата страна.",
  KP: "Самостоятелното пътуване и шофиране не са разрешени."
};
const hm = (iso) => { const d = new Date(iso); return isNaN(d) ? esc(iso) : d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }); };

function ticketTips(f) {
  const out = [];
  const ages = f.travellers.map((x) => x.age).filter((a) => a != null);
  if (ages.some((a) => a < 6)) out.push(t("Деца под 4–6 г. пътуват безплатно в повечето градски и железопътни мрежи (без отделно място)."));
  if (ages.some((a) => a >= 6 && a < 15)) out.push(t("Деца 6–14 г.: детски билети (обикновено −50%) във влаковете и градския транспорт."));
  if (ages.some((a) => a >= 12 && a < 28)) out.push(t("До 27 г.: младежки карти и тарифи (Interrail Youth, национални младежки карти, ISIC/EYCA); при много влакове — Interrail Global Pass."));
  if (f.travellers.some((x) => x.student)) out.push(t("Студенти: ISIC карта дава отстъпки в транспорта и музеите в много държави."));
  if (ages.some((a) => a >= 60) || f.travellers.some((x) => x.pensioner)) out.push(t("Пенсионери: пенсионерски тарифи (обикновено 60+/65+) и Interrail Senior (−10%) — носете документ за възраст или пенсионерска карта."));
  if (f.travellers.some((x) => x.refugee)) out.push(t("Бежанци / лица с международна закрила: в някои държави градският транспорт и музеите са безплатни или с намаление — носете документа си и питайте превозвача."));
  if (f.disabled) out.push(t("Хора с увреждания: безплатен/намален билет за придружител — заявете асистенция предварително."));
  out.push(t("Градски транспорт: при престой 3+ дни дневните/тридневните карти и плащането с карта с дневен таван обикновено са най-изгодни."));
  return out;
}

function staysPanel(plan) {
  const f = plan.form;
  const stops = (plan.stops || []).filter((s) => s.stay?.length || s.stayLinks);
  if (!stops.length) return `<p>${esc(t("Няма нощувки (еднодневно пътуване)."))}</p>`;
  return `<p class="note">${esc(t("Избрани видове: {types} · ценови клас:", { types: f.stayTypes.map((x) => t(STAY_BG[x])).join(", ") }))} <b>${esc(tierLabel(f.budget))}</b> ${esc(t("— първо са предложенията в този клас"))}${f.budget === "budget" ? esc(t(" (най-евтините отгоре)")) : f.budget === "lux" ? esc(t(" (най-скъпите/най-луксозните отгоре)")) : ""}.</p>` + stops.map((s) => `
    <div class="leg">
      <h3>${esc(s.city.name)} · ${esc(s.nights === 1 ? t("1 нощувка") : t("{n} нощувки", { n: s.nights }))}</h3>
      <div class="stays">${(s.stay || []).map((h, i) => stayCard(h, s, i === 0)).join("") || (plan.source === "live" ? altBlock(plan, s.code, t("настаняване в {city}", { city: s.city.name })) : `<p class="note">${esc(t("Няма данни — вижте линковете."))}</p>`)}</div>
      <h4>${esc(t("Търсене с попълнени дати и брой гости"))}</h4>${linkList(s.stayLinks || [])}
    </div>`).join("") + allInclusive(plan);
}

function stayCard(h, s, main) {
  const out = s.to ? new Date(parseDate(s.from).getTime() + s.nights * 86400000) : null;
  return `<div class="stay ${main ? "main" : ""}">
    ${main ? `<span class="badge">${esc(t("в програмата"))}</span>` : ""}
    <h4>${h.fromAI ? "✦ " : ""}${esc(h.name)}</h4>
    <div class="note">${esc(t(STAY_BG[h.kind] || h.type || ""))}${h.stars ? ` · ${"★".repeat(+h.stars || 0)}` : ""}${h.tier ? ` · ${esc(tierLabel(h.tier))}` : ""}</div>
    ${picsHtml(`${h.nameLocal || h.name} ${s.city.name}`, 3, imgUrl(h.image), h.url)}
    <p>🔑 ${esc(t("Настаняване:"))} ${fmtDate(s.from)}, ${esc(h.checkinTime || "14:00")}<br>🚪 ${esc(t("Напускане:"))} ${out ? fmtDate(out) : "—"}, ${esc(h.checkoutTime || "11:00")}</p>
    ${h.perPersonNight != null ? `<p>💶 <b>${money(h.perPersonNight, s.code)}</b> ${esc(t("на човек/нощ"))} · ${esc(t("общо"))} <b>${money(h.total, s.code)}</b>${h.taxes != null ? ` ${esc(t("(вкл. такси {t})", { t: money(h.taxes, s.code) }))}` : ` ${esc(t("+ туристическа такса"))}`}</p>` : `<p class="note">${esc(t("Цена: проверете в линковете (зависи от датите)."))}</p>`}
    ${h.now?.factor ? `<p class="old-price">${esc(t("Цената е от {y} г. ({p}) — преизчислена към {now} г. с +{pct}% инфлация.", { y: h.priceYear, p: locText(h.price), now: THIS_YEAR, pct: Math.round((h.now.factor - 1) * 100) }))}</p>` : h.price ? `<p class="note">${esc(locText(h.price))}${h.priceYear ? ` (${esc(t("{y} г.", { y: h.priceYear }))})` : ""}</p>` : ""}
    ${h.verify ? verifyHtml(h, h.nameLocal || h.name, s.city.name, "stay", state.plan) : ""}
    ${h.amenities?.length ? `<ul class="amen">${h.amenities.map((a) => `<li>${esc(t(a))}</li>`).join("")}</ul>` : ""}
    ${h.content ? `<p class="desc">${esc(h.content)}</p>` : ""}
    <div class="mini-links">${h.url ? `${ext(h.url, t("Официален сайт"))} · ` : ""}${(h.links || []).map((l) => ext(l.url, l.label)).join(" · ")} · <button type="button" class="btn-link" ${moreAttr({ title: h.name, name: h.name, place: s.city.name, wikidata: h.wikidata, image: h.image, url: h.url, desc: h.content })}>${esc(t("Повече ▸"))}</button></div>
  </div>`;
}

function allInclusive(plan) {
  const ai = (plan.stops || []).flatMap((s) => (s.stay || []).filter((h) => h.allInclusive != null).map((h) => ({ h, s })));
  return `<div class="leg"><h3>${esc(t("All inclusive (добавка)"))}</h3>
    ${ai.length ? `<ul>${ai.map(({ h, s }) => `<li>${esc(h.name)} (${esc(s.city.name)}): + ${money(h.allInclusive, s.code)} ${esc(t("на човек"))}</li>`).join("")}</ul>` : `<p class="note">${esc(t("Цените за all inclusive зависят от хотела и датите"))}${plan.source === "live" ? esc(t(" — използвайте линка „All inclusive оферти“ по-горе или AI маршрута за конкретни цени")) : ""}.</p>`}</div>`;
}

function refreshFood() {
  const f = state.plan.form;
  const days = filteredDays();
  const meals = days.flatMap((d) => d.items.filter((i) => i.kind === "food").map((i) => ({ ...i, day: d })));
  const mode = { restaurants: "ресторанти", supermarkets: "супермаркети", both: "ресторанти + супермаркет за обяд" }[f.food.mode];
  $("food-body").innerHTML = `<p class="note">${esc(t("Режим: {mode} · хранения: {meals} · близо до: {near}", { mode: t(mode), meals: f.food.meals.map((m) => t(MEAL_BG[m])).join(", "), near: f.food.near === "hotel" ? t("хотела") : t("забележителностите") }))}${f.food.prefs.length ? ` · ${esc(t("предпочитания: {list}", { list: f.food.prefs.map((p) => t(PREF_BG[p])).join(", ") }))}` : ""}. ${esc(t("Променете във формата и натиснете отново „Създай“."))}</p>
    <table class="tbl"><thead><tr><th>${esc(t("Ден"))}</th><th>${esc(t("Час"))}</th><th>${esc(t("Място"))}</th><th>${esc(t("Цена"))}</th><th></th></tr></thead><tbody>
    ${meals.map((m) => `<tr><td>${m.day.n}<br><small>${fmtDate(m.day.date)}</small></td><td>${fmtTime(m.time)}</td><td>${m.fromAI ? "✦ " : ""}<b>${esc(m.title)}</b>${m.note ? `<br><small class="note">${esc(m.note)}</small>` : ""}</td><td>${priceHtml({ ...m, kind: "food" }, m.day.code).replace(/^<div class="price">💶 /, "<div>")}</td><td>${m.free ? "" : `${ext(gmapsSearch(`${cleanTitle(m)} ${m.day.city}`), t("отзиви"))}`}</td></tr>`).join("")}
    </tbody></table>
    ${(state.plan.foodPicks || []).filter((x) => x.list.length).map((x) => `<h4>${esc(t("{city}: ресторанти — първо клас „{tier}“", { city: x.city, tier: tierLabel(f.budget) }))}</h4>
      <table class="tbl"><thead><tr><th>${esc(t("Място"))}</th><th>${esc(t("Клас"))}</th><th>${esc(t("Цена"))}</th><th></th></tr></thead><tbody>${x.list.map((r) => `<tr><td><b>${esc(r.name)}</b>${r.cuisine ? ` <small class="note">${esc(r.cuisine)}</small>` : ""}${r.desc ? `<br><small>${esc(r.desc.slice(0, 160))}</small>` : ""}</td>
        <td>${r.tier ? `<span class="tier tier-${r.tier}">${esc(tierLabel(r.tier))}</span>` : `<small class="note">${esc(t("неизвестен"))}</small>`}</td><td>${r.priceEur != null || r.priceObj ? money(r.priceEur, x.code, r.priceObj) : esc(locText(r.price) || "—")}${r.priceYear ? ` <small class="note">(${esc(t("{y} г.", { y: r.priceYear }))})</small>` : ""}</td>
        <td>${r.url ? ext(r.url, t("сайт")) + "<br>" : ""}${ext(gmapsSearch(`${r.name} ${x.city}`), t("отзиви"))}</td></tr>`).join("")}</tbody></table>`).join("")}
    ${(state.plan.foodLinks || []).map((x) => `<h4>${esc(t("{city} — търсене", { city: x.city }))}</h4>${linkList(x.links)}`).join("")}
    ${state.plan.foodTips?.length ? `<h4>${esc(t("Съвети"))}</h4><ul>${state.plan.foodTips.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}`;
}

function allSights() {
  const { plan } = state;
  const inProgram = new Set(plan.days.flatMap((d) => d.items.filter((i) => i.kind === "sight").map((i) => i.name || i.title)));
  const list = plan.days.flatMap((d) => d.items.filter((i) => i.kind === "sight").map((i) => ({ ...i, day: d.n, city: d.city, code: d.code })));
  for (const s of plan.stops || []) for (const x of s.sights || []) {
    if (!inProgram.has(x.name)) list.push({ title: x.name, name: x.name, kind: "sight", sightKind: x.kind, city: s.city.name, code: s.code, place: x.address || s.city.name, hours: x.hours, priceText: x.price, priceObj: x.priceObj, priceEur: x.now?.eurToday ?? null, priceOld: x.now?.factor && x.now.eur > 0 ? x.now.eur : null, priceYear: x.priceYear, desc: x.content, image: x.image, wikidata: x.wikidata, url: x.official || x.url, lat: x.lat, lon: x.lon, discount: x.discount });
  }
  return list;
}

function sightsFilter() {
  const kinds = [...new Set(allSights().map((s) => s.sightKind || "other"))];
  return `<fieldset class="chips"><legend>${esc(t("Вид забележителност"))}</legend>${kinds.map((k) => `<label><input type="checkbox" data-kind="${k}"><span>${esc(t(SIGHT_KIND_BG[k] || k))}</span></label>`).join("")}</fieldset>`;
}

function refreshSights() {
  const list = allSights().filter((s) => !state.kinds.size || state.kinds.has(s.sightKind || "other"));
  $("sights-body").innerHTML = `<div class="sights">${list.map((s) => `<article class="sight">
      <h4>${s.fromAI ? "✦ " : ""}${esc(s.title)}</h4>
      ${picsHtml(`${s.nameLocal || cleanTitle(s)} ${s.city}`, 3, imgUrl(s.image), s.url)}
      <div class="note">${esc(s.city)}${s.day ? ` · <b>${esc(t("Ден {n}", { n: s.day }))}</b>, ${fmtTime(s.time)}` : ` · ${esc(t("извън програмата"))}`} · ${esc(t(SIGHT_KIND_BG[s.sightKind] || ""))}</div>
      ${s.desc ? `<p class="desc">${esc(s.desc)}</p>` : ""}
      ${s.hours ? `<div class="note">🕘 ${esc(locText(s.hours))}</div>` : ""}
      ${priceHtml(s, s.code)}
      ${s.discount?.length ? `<div class="discount">🏷 ${s.discount.map((x) => esc(locText(x))).join("<br>")}</div>` : ""}
      <div class="mini-links">${s.url ? `<b>${ext(s.url, t("1. Официален сайт"))}</b> · ` : ""}${ext(googleSearch(`${cleanTitle(s)} ${s.city} ${t("билети работно време")}`), `${s.url ? "2. " : ""}${t("Google (билети, часове)")}`)} · ${ext(gmapsSearch(`${cleanTitle(s)} ${s.city}`), t("отзиви"))} · ${ext(`https://www.youtube.com/results?search_query=${encodeURIComponent(cleanTitle(s) + " " + s.city)}`, t("видео"))} · <button type="button" class="btn-link" ${moreAttr(s)}>${esc(t("Повече ▸"))}</button></div>
    </article>`).join("") || `<p class="note">${esc(t("Няма забележителности за избрания филтър."))}</p>`}</div>
  <p class="note">${esc(t("Часовете и цените на забележителностите проверявайте първо в официалния им сайт, след това в Google."))}</p>`;
  hydratePics($("sights-body"));
}

function guidesPanel(plan) {
  const f = plan.form;
  const modeTxt = { none: "без гид", guide: "с частен гид", group: "с група" }[f.tour];
  return `<p class="note">${esc(t("Избрано:"))} <b>${esc(t(modeTxt))}</b>.</p>
    ${plan.guided?.length ? `<h3>${esc(t("Организирани програми"))}</h3>${plan.guided.map((g) => `<div class="leg"><h4>${esc(g.name)} ${g.price_eur != null ? `· ${money(g.price_eur, plan.countries[0]?.code)}` : ""}</h4><p class="note">${esc(g.operator || "")}</p>${g.program?.length ? `<ol>${g.program.map((p) => `<li>${esc(p)}</li>`).join("")}</ol>` : ""}${ext(g.url, t("Към програмата"))}</div>`).join("")}` : ""}
    <h3>${esc(t("Местни гидове и турове"))}</h3>${(plan.tours || []).map((x) => `<h4>${esc(x.city)}</h4>${linkList(x.links)}`).join("")}
    <h3>${esc(t("Маршрути и отзиви от хора, които са били там (форуми, блогове)"))}</h3>
    ${plan.countries.map((c) => `<h4>${esc(c.name)}</h4>${linkList(c.reports || [])}`).join("")}
    <h3>${esc(t("Други маршрути онлайн"))}</h3>${plan.countries.map((c) => `<h4>${esc(c.name)}</h4>${linkList(c.refs || [])}`).join("")}
    ${plan.refs?.length ? linkList(plan.refs) : ""}`;
}

const tel = (n) => `<a href="tel:${esc(String(n).replace(/[^\d+]/g, ""))}">${esc(n)}</a>`;
const PLUG_STD = [[/NEMA 1-15/i, "A"], [/NEMA 5-15/i, "B"], [/europlug|CEE 7\/16/i, "C"], [/BS 546/i, "D"], [/CEE 7\/5|french/i, "E"], [/schuko|CEE 7\/4/i, "F"], [/BS 1363/i, "G"], [/SI 32/i, "H"],
  [/AS\/NZS 3112|AS 3112/i, "I"], [/SEV 1011|swiss/i, "J"], [/107-2-D1|danish/i, "K"], [/CEI 23-50|italian/i, "L"], [/SANS 164|IEC 60906/i, "N"], [/TIS 166/i, "O"]];
function plugLinks(plugs) {
  if (!plugs) return "—";
  return plugs.split(/,\s*/).filter(Boolean).map((p) => {
    const m = /(?:type|тип|typ)\s*([A-O])\b/i.exec(p) || [null, PLUG_STD.find(([re]) => re.test(p))?.[1]];
    if (!m[1]) return esc(p);
    return ext(`https://www.worldstandards.eu/electricity/plugs-and-sockets/${m[1].toLowerCase()}/`, t("Тип {x}", { x: m[1].toUpperCase() }));
  }).join(", ");
}
function contactsHtml(plan, c) {
  const e = c.embassy, f = plan.form;
  const rows = [];
  rows.push(`<li>🚨 ${esc(t("Спешна помощ:"))} ${String(c.info?.emergency || "112").split(/,\s*/).map(tel).join(", ")}${c.info?.emergency && !/\b112\b/.test(c.info.emergency) ? ` · ${esc(t("от мобилен телефон:"))} ${tel("112")}` : ""}</li>`);
  if (e) rows.push(`<li>🏛 ${e.site ? ext(e.site, e.name) : esc(e.name)}${e.address ? ` — ${e.lat != null ? ext(gmapsSearch(`${e.lat},${e.lon}`), e.address) : esc(e.address)}` : ""}${e.phone ? ` · ☎ ${tel(e.phone)}` : ""}${e.mail ? ` · ✉ <a href="mailto:${esc(e.mail)}">${esc(e.mail)}</a>` : ""}</li>`);
  else rows.push(`<li>🏛 ${esc(t("Посолство на {country}:", { country: countryName(f.passport) }))} ${ext(googleSearch(`embassy of ${enCountry(f.passport)} in ${c.en || c.name}`), t("търсене на адрес и телефон"))}</li>`);
  for (const m of c.visa?.mfa || []) rows.push(`<li>🌐 ${ext(m.url, m.label)}</li>`);
  if (f.passport === "BG") rows.push(`<li>📞 ${esc(t("Ситуационен център на МВнР (24/7):"))} ${ext("https://www.mfa.bg/bg/situation-centre", t("телефони и контакти"))}</li>`);
  rows.push(`<li>ℹ️ ${ext(googleSearch(`${c.en || c.name} official tourism website`), t("Официален туристически сайт на държавата (търсене)"))}</li>`);
  return `<h4>${esc(t("Контакти"))}</h4><ul class="contacts">${rows.join("")}</ul>`;
}

function infoPanel(plan) {
  return plan.countries.map((c) => `<h3>${esc(c.name)}</h3><div class="overview">
      <div><strong>${esc(t("Столица"))}</strong>${esc(c.info?.capital || "—")}</div>
      <div><strong>${esc(t("Валута"))}</strong>${esc((c.info?.currencies || []).join(", ") || "—")}${c.info?.currencies?.[0] && FX.rates?.[c.info.currencies[0]] && c.info.currencies[0] !== CURR.home ? `<br><small>1 ${esc(CURR.home)} = ${(FX.rates[c.info.currencies[0]] / (FX.rates[CURR.home] || 1)).toFixed(2)} ${esc(c.info.currencies[0])}</small>` : ""}</div>
      <div><strong>${esc(t("Език"))}</strong>${esc(c.info?.languages || "—")}</div>
      <div><strong>${esc(t("Електрически контакти"))}</strong>${plugLinks(c.info?.plugs)}</div>
      <div><strong>${esc(t("Спешни номера"))}</strong>${String(c.info?.emergency || "112").split(/,\s*/).map(tel).join(", ")}</div>
      <div><strong>${esc(t("Движение"))}</strong>${esc(c.info?.drive || "—")}</div>
      ${INFL[c.code] ? `<div><strong>${esc(t("Инфлация"))}</strong>${Object.entries(INFL[c.code]).slice(-1).map(([y, v]) => `${v.toFixed(1)}% (${esc(t("{y} г.", { y }))})`).join("")}</div>` : ""}</div>
      ${contactsHtml(plan, c)}
      ${c.holidays?.length ? `<p><b>${esc(t("Празници по време на пътуването:"))}</b> ${c.holidays.map((h) => `${fmtDate(h.date)} – ${esc(h.localName || h.name)}`).join("; ")}</p>` : ""}`).join("") +
    `<p class="note">${esc(t("Данни на живо: Уикипедия, Wikidata, Wikivoyage, OpenStreetMap{poi}, Transitous, OSRM, Open-Meteo, Nager.Date, ExchangeRate-API, Световна банка, Openverse, MyMemory, Passport Index.", { poi: plan.poiSources?.length ? ` (${plan.poiSources.join(", ")})` : "" }))}</p>`;
}

function downloadIcs(plan) {
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = (date, mins) => `${date.replace(/-/g, "")}T${pad(Math.floor(mins / 60) % 24)}${pad(Math.round(mins) % 60)}00`;
  const e = (s) => String(s || "").replace(/[\\,;]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
  const out = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Gaz pat da vidi//" + LANG.toUpperCase()];
  plan.days.forEach((d) => d.items.forEach((it, i) => {
    const end = Math.min(it.end || (d.items[i + 1]?.time ?? it.time + 60), 23 * 60 + 59);
    out.push("BEGIN:VEVENT", `UID:${d.date}-${i}-${Math.round(it.time)}@gaz-pat`, `DTSTAMP:${stamp(new Date().toISOString().slice(0, 10), 0)}`,
      `DTSTART:${stamp(d.date, it.time)}`, `DTEND:${stamp(d.date, Math.max(end, it.time + 15))}`, `SUMMARY:${e(it.title)}`, `LOCATION:${e(it.place || d.city)}`,
      `DESCRIPTION:${e([it.note, it.priceEur != null ? `≈ ${money(it.priceEur, d.code)}` : ""].filter(Boolean).join(" · "))}`, "END:VEVENT");
  }));
  out.push("END:VCALENDAR");
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([out.join("\r\n")], { type: "text/calendar" })), download: "itinerary.ics" });
  a.click();
  URL.revokeObjectURL(a.href);
}
