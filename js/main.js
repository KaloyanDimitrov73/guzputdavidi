import { loadLang, translateDom, t, LANG, LANGS, setLang, locale } from "./i18n.js?v=2026-12-11";
import { $, esc, countryName, enCountry, isoDate, addDays, parseDate } from "./util.js?v=2026-12-11";
import { SIGHT_KIND_BG, wvPage, parseCities } from "./wikivoyage.js?v=2026-12-11";
import { cityLabels, fuelSpec } from "./live.js?v=2026-12-11";
import { buildLivePlan } from "./planner.js?v=2026-12-11";
import { buildAIPlan, PROVIDERS, askAI, SITE_MODEL, SITE_MODEL_LABEL } from "./ai.js?v=2026-12-11";
import { verifyPlan, aiVerify, openGaps, liveGaps, aiFillLive, markManual } from "./verify.js?v=2026-12-11";
import { renderPlan } from "./render.js?v=2026-12-11";
import { setImageSearch } from "./pics.js?v=2026-12-11";
import { startBackground } from "./bg.js?v=2026-12-11";

const ISO = "AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH CM CA CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI XK KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG KP MK NO OM PK PW PS PA PG PY PE PH PL PT PR QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA KR SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW".split(" ");
let countries, byName;
const dests = [];
const store = {
  get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } },
  set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* storage blocked */ } }
};

function init() {
  translateDom();
  const title = LANGS[LANG].title;
  document.title = title;
  $("site-title").textContent = title;
  $("brand-name").textContent = title;
  document.querySelector('meta[property="og:title"]')?.setAttribute("content", title);
  $("lang-switch").innerHTML = Object.entries(LANGS).map(([k, l]) => `<button type="button" data-lang="${k}" lang="${k}" title="${esc(l.label)}" aria-current="${k === LANG}">${l.short}</button>`).join("");
  $("lang-switch").addEventListener("click", (e) => { const b = e.target.closest("[data-lang]"); if (b) setLang(b.dataset.lang); });
  startBackground();

  countries = ISO.map((code) => ({ code, name: countryName(code) })).sort((a, b) => a.name.localeCompare(b.name, LANG));
  byName = new Map(countries.map((c) => [c.name.toLowerCase(), c.code]));
  // На английски/немски/руски се приемат и английските имена на държавите.
  countries.forEach((c) => { const en = enCountry(c.code).toLowerCase(); if (!byName.has(en)) byName.set(en, c.code); });
  $("passport").innerHTML = `<option value="" selected disabled>${esc(t("Изберете държава"))}</option>` +
    countries.map((c) => `<option value="${c.code}">${esc(c.name)}</option>`).join("");
  $("country-list").innerHTML = countries.map((c) => `<option value="${esc(c.name)}"></option>`).join("");
  const start = addDays(new Date(), 30);
  $("start").value = isoDate(start);
  $("end").value = isoDate(addDays(start, 6));
  $("start").min = isoDate(new Date());
  $("sight-kinds").insertAdjacentHTML("beforeend", Object.entries(SIGHT_KIND_BG).filter(([k]) => k !== "other")
    .map(([k, v]) => `<label><input type="checkbox" name="sight" value="${k}" ${["museum", "history", "castle", "view"].includes(k) ? "checked" : ""}><span>${esc(t(v))}</span></label>`).join(""));
  addTraveller();

  $("dest-add").addEventListener("click", addDest);
  $("dest-search").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addDest(); } });
  $("dest-search").addEventListener("change", () => { if (byName.has($("dest-search").value.trim().toLowerCase())) addDest(); });
  $("dest-list").addEventListener("click", (e) => {
    const i = e.target.closest("[data-remove]")?.dataset.remove;
    if (i != null) { dests.splice(+i, 1); renderDests(); }
  });
  $("dest-list").addEventListener("input", (e) => { if (e.target.dataset.cities != null) dests[+e.target.dataset.cities].cities = e.target.value; });
  $("add-traveller").addEventListener("click", () => addTraveller());
  $("travellers").addEventListener("click", (e) => {
    if (e.target.closest("[data-rm]") && $("travellers").children.length > 1) { e.target.closest(".traveller").remove(); renumber(); }
  });
  const syncCar = () => { $("car-opts").hidden = radio("transport") === "public"; };
  document.querySelectorAll('input[name="transport"]').forEach((r) => r.addEventListener("change", () => {
    syncCar();
    if (radio("transport") !== "public") document.querySelector("details.filters").open = true;
  }));
  syncCar();
  // Калкулатор за гориво: мерната единица (л или кг за метан) и примерните стойности следват избрания вид гориво.
  const syncFuel = () => {
    const sp = fuelSpec($("car-type").value), u = t(sp.unit), n = (v) => v.toLocaleString(locale());
    $("lbl-cons").textContent = t("Разход ({u}/100 км)", { u });
    $("lbl-tank").textContent = t("Резервоар ({u})", { u });
    $("lbl-fuel").textContent = t("Цена на горивото (€/{u})", { u });
    $("car-cons").placeholder = t("напр. {v}", { v: n(sp.cons) });
    $("car-tank").placeholder = t("напр. {v}", { v: n(sp.tank) });
  };
  $("car-type").addEventListener("change", syncFuel);
  syncFuel();

  $("ai-provider").innerHTML = Object.entries(PROVIDERS).map(([k, p]) => `<option value="${k}">${esc(p.label)}</option>`).join("");
  $("ai-provider").value = store.get("wl-provider") || "anthropic";
  $("ai-provider").addEventListener("change", syncProvider);
  syncProvider();

  // Снимки от Google Images (чрез сайта, Serper.dev или Google Programmable Search)
  $("img-provider").value = store.get("wl-img-provider") || "site";
  $("img-key").value = store.get("wl-img-key");
  $("img-cx").value = store.get("wl-img-cx");
  $("img-remember").checked = !!$("img-key").value;
  const syncImg = () => {
    const p = $("img-provider").value;
    $("img-cx-wrap").hidden = p !== "google";
    $("img-key").disabled = p === "site" || p === "none";
    const serper = '<a href="https://serper.dev/" target="_blank" rel="noopener">serper.dev</a>';
    $("img-help").innerHTML = p === "site" ? t("Безплатен ключ: {link} → „Serper.dev — собствен ключ“.", { link: serper })
      : p === "none" ? esc(t("Снимки само от официалните сайтове и Openverse."))
      : p === "serper" ? t("Безплатен ключ (2500 търсения): {link}.", { link: serper })
      : t("Ключ: {console}; идентификатор: {pse} (включете „Търсене на изображения“).", {
        console: '<a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">Google Cloud Console</a>',
        pse: '<a href="https://programmablesearchengine.google.com/" target="_blank" rel="noopener">programmablesearchengine.google.com</a>' }) + " " + esc(t("Google не приема нови клиенти за тази услуга и я спира на 1.1.2027 — препоръчваме Serper.dev."));
    setImageSearch({ provider: p, key: $("img-key").value.trim(), cx: $("img-cx").value.trim() });
    const keep = $("img-remember").checked;
    store.set("wl-img-provider", p);
    store.set("wl-img-key", keep ? $("img-key").value.trim() : "");
    store.set("wl-img-cx", keep ? $("img-cx").value.trim() : "");
  };
  ["img-provider", "img-key", "img-cx", "img-remember"].forEach((id) => $(id).addEventListener("change", syncImg));
  // собственият ключ важи веднага, докато се въвежда (без да чака напускане на полето)
  ["img-key", "img-cx"].forEach((id) => $(id).addEventListener("input", () => setImageSearch({ key: $("img-key").value.trim(), cx: $("img-cx").value.trim() })));
  window.addEventListener("wl-img-error", (e) => {
    let w = $("img-error");
    if (!w) { w = document.createElement("p"); w.id = "img-error"; w.className = "vf-tag"; $("img-help").after(w); }
    w.textContent = `⚠ ${e.detail}`;
  });
  syncImg();

  $("trip-form").addEventListener("submit", (e) => { e.preventDefault(); run("live"); });
  $("ai-btn").addEventListener("click", () => run("ai"));
  window.addEventListener("wl-run-ai", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    run("ai");
  });
  const online = () => { $("offline").hidden = navigator.onLine; };
  window.addEventListener("online", online); window.addEventListener("offline", online); online();
}

function syncProvider() {
  const k = $("ai-provider").value, p = PROVIDERS[k];
  $("ai-model").value = store.get(`wl-model-${k}`) || p.model;
  $("ai-key").placeholder = p.keyHint;
  $("ai-key").value = store.get(`wl-key-${k}`);
  $("ai-remember").checked = !!$("ai-key").value;
  $("ai-key-help").innerHTML = t("Ключ от {link} (задайте лимит на разходите). Без ключ: {models}.", {
    link: `<a href="${p.keyUrl}" target="_blank" rel="noopener">${new URL(p.keyUrl).host}</a>`, models: esc(t(SITE_MODEL_LABEL)) });
}

const TAGS = [["student", "Студент"], ["pensioner", "Пенсионер"], ["refugee", "Бежанец"], ["disabled", "С увреждане"]];
function addTraveller() {
  const div = document.createElement("div");
  div.className = "traveller";
  div.innerHTML = `<span class="t-label"></span>
    <input type="number" class="t-age" min="0" max="110" inputmode="numeric" placeholder="${esc(t("Възраст"))}" aria-label="${esc(t("Възраст"))}" required>
    <span class="tags">${TAGS.map(([k, l]) => `<label class="tag-check"><input type="checkbox" class="t-${k}"><span>${esc(t(l))}</span></label>`).join("")}</span>
    <button type="button" class="btn-icon rm" data-rm aria-label="${esc(t("Премахни пътник"))}" title="${esc(t("Премахни пътник"))}">×</button>`;
  $("travellers").appendChild(div);
  renumber();
}
function renumber() {
  [...$("travellers").children].forEach((d, i) => { d.querySelector(".t-label").textContent = t("Пътник {n}", { n: i + 1 }); });
}

function addDest() {
  const code = byName.get($("dest-search").value.trim().toLowerCase());
  if (!code) { $("form-error").textContent = t("Изберете държава от списъка с предложения."); return; }
  if (!dests.some((d) => d.code === code)) dests.push({ code, cities: "" });
  $("dest-search").value = "";
  $("form-error").textContent = "";
  renderDests();
  loadExamples(code);
}

// Примерни градове за полето „Градове по избор“ — за избраната държава (Wikivoyage + имена от Wikidata на езика на сайта).
const examples = {};
const citiesPlaceholder = (code) => examples[code]?.length
  ? t("Градове по избор, напр. {ex} (празно = автоматично)", { ex: examples[code].join(t(" или ")) })
  : t("Градове по избор (празно = автоматично)");
async function loadExamples(code) {
  if (examples[code]) return;
  examples[code] = [];
  try {
    const page = await wvPage(enCountry(code));
    const cities = parseCities(page.text).slice(0, 2);
    const labels = await cityLabels(cities.map((c) => c.wikidata).filter(Boolean)).catch(() => ({}));
    examples[code] = cities.map((c) => labels[c.wikidata]?.name || c.name).filter(Boolean);
  } catch { /* без примери */ }
  const i = dests.findIndex((d) => d.code === code);
  const input = document.querySelector(`[data-cities="${i}"]`);
  if (input) input.placeholder = citiesPlaceholder(code);
}

function renderDests() {
  $("dest-list").innerHTML = dests.map((d, i) => `<li><b>${i + 1}. ${esc(countryName(d.code))}</b>
    <input data-cities="${i}" value="${esc(d.cities)}" placeholder="${esc(citiesPlaceholder(d.code))}" aria-label="${esc(t("Градове в {country}", { country: countryName(d.code) }))}">
    <button type="button" class="btn-icon" data-remove="${i}" aria-label="${esc(t("Премахни"))}">×</button></li>`).join("");
}

const radio = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value;
const checks = (name) => [...document.querySelectorAll(`input[name="${name}"]:checked`)].map((x) => x.value);
const numOrNull = (id) => { const v = $(id).value.trim(); return v === "" || isNaN(+v) ? null : +v; };

function readForm() {
  const err = $("form-error");
  err.textContent = "";
  const pending = $("dest-search").value.trim();
  if (pending && byName.has(pending.toLowerCase())) addDest();
  const travellers = [...document.querySelectorAll(".traveller")].map((tr) => {
    const age = tr.querySelector(".t-age").value;
    const o = { age: age === "" ? null : +age };
    TAGS.forEach(([k]) => { o[k] = tr.querySelector(`.t-${k}`).checked; });
    return o;
  });
  const f = {
    lang: LANG,
    origin: $("origin").value.trim(), passport: $("passport").value,
    dests: dests.map((d) => ({ code: d.code, cities: d.cities.split(",").map((s) => s.trim()).filter(Boolean) })),
    start: $("start").value, end: $("end").value, flex: +$("flex").value, travellers, disabled: travellers.some((x) => x.disabled),
    budget: $("budget").value, pace: $("pace").value, tour: $("tour").value, sightKinds: checks("sight"),
    food: { mode: radio("food-mode"), meals: checks("meal"), near: radio("food-near"), prefs: checks("pref") },
    stayTypes: checks("stay"), transport: radio("transport"),
    // празно поле = стойност по подразбиране (разход/резервоар) или актуалната цена на горивото по маршрута
    car: { cons: numOrNull("car-cons"), tank: numOrNull("car-tank"), fuel: numOrNull("car-fuel"), fuelType: $("car-type").value },
    notes: $("ai-notes").value.trim()
  };
  const fail = (m) => { err.textContent = m; return null; };
  if (!f.origin) { $("origin").focus(); return fail(t("Въведете откъде тръгвате.")); }
  if (!f.passport) { $("passport").focus(); return fail(t("Изберете държавата на паспорта / личната карта.")); }
  if (!f.dests.length) { $("dest-search").focus(); return fail(t("Добавете поне една дестинация.")); }
  if (travellers.some((x) => x.age == null || x.age < 0)) { document.querySelector(".t-age:placeholder-shown")?.focus(); return fail(t("Въведете възрастта на всеки пътник (нужна е за авиокомпаниите и отстъпките).")); }
  if (!f.start || !f.end) return fail(t("Изберете дати."));
  f.nights = Math.round((parseDate(f.end) - parseDate(f.start)) / 86400000);
  if (f.nights < 1) return fail(t("Датата на връщане трябва да е след датата на тръгване."));
  if (f.nights > 30) return fail(t("Пътуването може да е до 30 нощувки."));
  if (f.dests.length * 2 > f.nights + 1) return fail(t("{n} нощувки са малко за {c} държави — нужни са поне 2 дни на държава.", { n: f.nights, c: f.dests.length }));
  if (!f.stayTypes.length) f.stayTypes = ["hotel"];
  if (!f.food.meals.length) f.food.meals = ["lunch", "dinner"];
  return f;
}

// AI доставчик: собственият ключ, ако е въведен; иначе безплатните модели на сайта (през проксито).
function aiConfig() {
  let provider = $("ai-provider").value, model = $("ai-model").value.trim() || PROVIDERS[provider].model;
  const key = $("ai-key").value.trim();
  store.set("wl-provider", provider);
  store.set(`wl-model-${provider}`, model);
  store.set(`wl-key-${provider}`, $("ai-remember").checked ? key : "");
  if (!key) { provider = "openrouter"; model = SITE_MODEL; }
  return { provider, key, model, own: !!key };
}

let busy = false;
async function run(mode) {
  if (busy) return;
  const f = readForm();
  if (!f) return;
  if (!navigator.onLine) { $("form-error").textContent = t("Няма интернет връзка."); return; }
  const ai = aiConfig();
  const ask = (sys, user, onS) => askAI(ai.provider, ai.key, ai.model, sys, user, onS);
  busy = true;
  $("live-btn").disabled = $("ai-btn").disabled = true;
  $("progress").hidden = false;
  const status = (m) => { $("status").textContent = m; };
  const out = $("results");
  try {
    const plan = mode === "ai" ? await buildAIPlan(f, ai.provider, ai.key, ai.model, status) : await buildLivePlan(f, status);
    if (!plan.days.length) throw new Error(t("Не се получи програма по дни."));
    if (mode === "ai") {
      // 1) AI данните → проверка и допълване от отворени онлайн източници (само липсващото/съмнителното)
      try { await verifyPlan(plan, status); } catch (e) { console.error(e); plan.warnings.push(t("Проверка на данните: {m}", { m: e.message })); }
      // 2) останалите пропуски → целева AI заявка с уеб търсене (само със собствен ключ — безплатните модели нямат търсене)
      const gaps = plan.verify && ai.own ? openGaps(plan).length : 0;
      if (gaps) plan.verify.aiRunning = gaps;
      renderPlan(plan, out);
      if (gaps) {
        try { await aiVerify(plan, ask, status); } catch (e) { console.error(e); plan.warnings.push(t("Целева AI проверка: {m}", { m: e.message })); }
        plan.verify.aiRunning = 0;
      }
      markManual(plan);   // 3) каквото още липсва → какво да проверите сами и къде
      renderPlan(plan, out, { keepView: true });
    } else {
      // 1) онлайн данни; 2) непълните/остарелите места → автоматично заместване от AI;
      // 3) AI данните → проверка онлайн; 4) останалото → какво да проверите сами и къде
      const gaps = liveGaps(plan);
      plan.aiFill = gaps.length ? { gaps: gaps.length, filled: 0, running: true } : null;
      renderPlan(plan, out);
      if (gaps.length) {
        try {
          status(t("Непълни онлайн данни ({n}) — допълване с AI…", { n: gaps.length }));
          await aiFillLive(plan, ask, status);
          await verifyPlan(plan, status, { only: (o) => o.fromAI });
          if (ai.own && openGaps(plan).length) await aiVerify(plan, ask, status);
        } catch (e) { console.error(e); plan.warnings.push(t("AI допълване: {m}", { m: e.message })); }
        if (plan.aiFill) plan.aiFill.running = false;
      }
      markManual(plan);
      renderPlan(plan, out, { keepView: true });
    }
    status(t("Готово: {d}.", { d: new Date().toLocaleString(LANGS[LANG].locale) }));
    setTimeout(() => { if (!busy) $("progress").hidden = true; }, 4000);
  } catch (e) {
    console.error(e);
    $("progress").hidden = true;
    $("form-error").textContent = t("Грешка: {m}", { m: e.message });
    if (e.raw) { out.hidden = false; out.innerHTML = `<div class="card"><h2>${esc(t("Необработен AI отговор"))}</h2><pre class="raw">${esc(e.raw)}</pre></div>`; }
  } finally {
    busy = false;
    $("live-btn").disabled = $("ai-btn").disabled = false;
  }
}

await loadLang();
init();
