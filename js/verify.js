// Проверка на AI маршрути: намира липсващи или съмнителни данни (цени, работно време, дали обектът работи),
// търси онлайн САМО тях (Wikivoyage, OpenStreetMap, Wikidata; по избор — целева AI заявка с уеб търсене)
// и ги заменя, когато има надежден източник. Иначе отбелязва „Липсва надеждна информация“ с контакти за ръчна проверка.
import { bgText, fetchJSON, politeNominatim, enc, esc, ext, parsePrice, priceNow, toEUR, THIS_YEAR, parseDate, money, googleSearch, gmapsSearch, haversineKm, toMins, enCountry } from "./util.js?v=2026-12-11";
import { t, LANG, langName, locale } from "./i18n.js?v=2026-12-11";
import { placeLinks } from "./links.js?v=2026-12-11";
import { overpass, geocode } from "./live.js?v=2026-12-11";
import { wvPage, wvSearch, parseListings, parseDistricts, closedDays, wvUrl } from "./wikivoyage.js?v=2026-12-11";

const PRICED = ["sight", "food", "stay", "tour", "transit", "flight"];
const PLACES = ["sight", "food", "stay"];
// Неясни/непотвърдени данни от AI — на български, английски, немски и руски.
const VAGUE = new RegExp([
  "не може|непровер|непотвърд|не е (провер|потвърд)|приблиз|ориентир|около|оценка|неизвест|варира|зависи",
  "n\\/a|unknown|tbd|approx|estimate|varies|unverified|not (verified|confirmed)|depends|roughly|around",
  "ca\\.|circa|ungefähr|geschätzt|variiert|unbekannt|nicht (bestätigt|überprüft|verifiziert)|abhängig",
  "примерно|приблиз|около|оценк|неизвест|варьир|зависит|не (провер|подтвержд)",
  "\\?"].join("|"), "i");
const SKIP_TITLE = /свободен избор|свободно време|оставяне на багажа|освобождаване|напускане|по избор|free time|at leisure|own choice|your choice|check-?out|luggage|freizeit|freie wahl|gepäck|auschecken|свободное время|свободный выбор|по желанию|багаж|выезд|выселение/i;
const skipItem = (it) => !!(it.free || it.logistic) || SKIP_TITLE.test(it.title || "");
const weekday = (date) => parseDate(date).toLocaleDateString(locale(), { weekday: "long" });
const NEED_BG = { price: "цена", hours: "работно време", open: "дали обектът работи", schedule: "разписание и цени на транспорта" };
const needLabel = (k) => t(NEED_BG[k] || k);

// ---------- имена: нормализация и сравнение ----------
const CYR = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sht", ъ: "a", ь: "", ю: "yu", я: "ya", ё: "e", ы: "y", э: "e" };
const STOP = new Set(("the and des del della der die das von van hotel hostel motel restaurant ristorante restaurante museum musee museo cafe caffe bar pub inn " +
  "house guest guesthouse apartments apartment church cathedral basilica park garden square street place palace castle tower chateau " +
  "hotel restorant muzey tsarkva katedrala dvorets zamak kula ploshtad obyad vecherya zakuska nastanyavane poseshtenie razhodka kashta gosti").split(" "));
const stripBgArticle = (w) => /[а-я]/i.test(w) && w.length > 5 ? w.replace(/(ът|ят|та|то|те|а|я)$/i, "") : w;
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[а-яёыэ]/g, (c) => CYR[c] ?? c);
const words = (s) => String(s || "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const toks = (s, extra) => new Set(words(s).map((w) => norm(stripBgArticle(w))).filter((t) => t.length >= 3 && !STOP.has(t) && !extra?.has(t)));

function nameScore(aNames, bNames, stop) {
  let best = 0;
  for (const a of aNames) for (const b of bNames) {
    if (!a || !b) continue;
    const na = words(norm(a)).join(" "), nb = words(norm(b)).join(" ");
    if (na && na === nb) return 1;
    const A = toks(a, stop), B = toks(b, stop);
    if (!A.size || !B.size) continue;
    let ov = 0, len = 0;
    for (const t of A) if (B.has(t)) { ov++; len += t.length; }
    if (len < 4) continue;
    best = Math.max(best, (ov / Math.min(A.size, B.size)) * (0.7 + 0.3 * ov / Math.max(A.size, B.size)));
  }
  return best;
}

const cleanTitle = (s) => String(s || "")
  .replace(/^(Обяд|Вечеря|Закуска|Настаняване|Check-in|Посещение на|Разходка (в|до|из)|Вход в|Lunch|Dinner|Breakfast|Visit (to|of)|Walk (in|to|through)|Entry to|Mittagessen|Abendessen|Frühstück|Besuch (des|der|von)|Обед|Ужин|Завтрак|Заселение|Посещение)\s*:?\s*/i, "")
  .replace(/^[^:]{2,24}:\s+/, "")
  .replace(/\s*\((супермаркет|ресторант|кафе|supermarket|restaurant|cafe|café|Supermarkt|ресторан|кафе)\)$/i, "").trim();
const placeNames = (it) => [it.name, it.nameLocal, /\(([^)]{3,})\)/.exec(it.title || "")?.[1], cleanTitle(it.title)].filter(Boolean);

// Ключови думи за търсене в OpenStreetMap (само букви и цифри — без нужда от escape в Overpass).
function keyTokens(names, stop) {
  const out = new Set();
  for (const n of names) {
    words(n).map(stripBgArticle).filter((w) => w.length >= 4 && !STOP.has(norm(w)) && !stop.has(norm(w)))
      .sort((a, b) => b.length - a.length).slice(0, 2).forEach((w) => out.add(w));
  }
  return [...out];
}

// ---------- 1) одит: какво липсва или е съмнително ----------
function needsOf(o, kind, isStay) {
  const need = new Set(), why = [];
  if (PRICED.includes(kind)) {
    const has = isStay ? o.perPersonNight != null : (o.priceEur != null || o.priceObj);
    if (!has) { need.add("price"); why.push(t("няма цена")); }
    else if (o.confidence === "low" || VAGUE.test(o.priceText || "") || (o.fromAI && o.confidence !== "high")) { need.add("price"); why.push(t("цената не е потвърдена от AI")); }
    else if (o.priceYear && o.priceYear < THIS_YEAR - 1) { need.add("price"); why.push(t("цената е от {y} г.", { y: o.priceYear })); }
  }
  if (["sight", "food"].includes(kind) && (!o.hours || VAGUE.test(o.hours) || (o.fromAI && o.confidence !== "high"))) { need.add("hours"); why.push(t("няма надеждно работно време")); }
  if (PLACES.includes(kind)) need.add("open");
  return { need, why };
}

const newVerify = (need, why) => ({ state: "pending", need: [...need], why, fixed: [], confirmed: [], missing: [], notes: [], doubts: [], sources: [], contacts: {} });

function collect(plan, only) {
  const ok = (o) => !only || only(o);
  const cityPage = (name) => plan.stops?.find((s) => s.city.name === name)?.city.page || name;
  const targets = new Map(), others = [];
  const add = (obj, ref, kind, names, city, code, date, lat, lon) => {
    const { need, why } = needsOf(obj, kind, ref.type === "stay");
    obj.verify = newVerify(need, why);
    if (!PLACES.includes(kind)) {
      if (need.size) others.push({ obj, ...ref, kind, name: names[0] || "", city, cityEn: cityPage(city), code, date });
      else obj.verify.state = "ok";
      return;
    }
    const key = `${norm(city)}|${words(norm(names[0])).join(" ")}`;
    let t = targets.get(key);
    if (!t) targets.set(key, t = { key, names: [], kind, city, cityEn: cityPage(city), code, dates: [], lat: null, lon: null, need: new Set(), refs: [] });
    names.forEach((n) => n && !t.names.includes(n) && t.names.push(n));
    if (date) t.dates.push(date);
    need.forEach((n) => t.need.add(n));
    if (t.lat == null && lat != null && isFinite(lat)) { t.lat = lat; t.lon = lon; }
    t.refs.push({ obj, ...ref, kind });
  };
  for (const d of plan.days) for (const it of d.items) {
    // полетите в програмата се проверяват по линиите на летищата (routeCheck), не като места в OSM/Wikivoyage
    if (!PRICED.includes(it.kind) || it.kind === "flight" || skipItem(it) || !ok(it)) continue;
    add(it, { type: "item", day: d }, it.kind, placeNames(it), d.city, d.code, d.date, it.lat, it.lon);
  }
  for (const s of plan.stops || []) for (const h of s.stay || []) {
    if (!ok(h)) continue;
    add(h, { type: "stay", stop: s }, "stay", [h.nameLocal, h.name].filter(Boolean), s.city.name, s.code, s.from, h.lat, h.lon);
  }
  // Полети и транспорт между градовете: цените се променят постоянно — проверка само при липса.
  for (const fl of plan.flights || []) for (const o of fl.options || []) {
    if (!ok(o) || (o.price_eur != null && !VAGUE.test(o.notes || ""))) continue;
    o.verify = newVerify(["price"], [t("няма цена на билета")]);
    others.push({ obj: o, type: "flight", fl, kind: "flight", name: `${o.airline || ""} ${o.flight_no || ""}`.trim(), from: fl.fromAirports?.[0]?.iata || fl.fromLabel, to: fl.toAirports?.[0]?.iata, date: fl.date, code: fl.code });
  }
  for (const tr of plan.transfers || []) for (const o of tr.options || []) {
    if (!ok(o) || o.price_eur != null) continue;
    o.verify = newVerify(["price"], [t("няма цена на билета")]);
    others.push({ obj: o, type: "transfer", tr, kind: "transit", name: `${o.mode || ""} ${o.operator || ""}`.trim(), from: tr.from, to: tr.to, date: tr.date, code: tr.code });
  }
  return { targets: [...targets.values()], others };
}

// ---------- 2) онлайн източници ----------
async function wvListings(cityEn) {
  let page;
  try { page = await wvPage(cityEn); } catch {
    const t = (await wvSearch(cityEn, 1))[0];
    if (!t) return { listings: [], title: null };
    page = await wvPage(t);
  }
  const listings = parseListings(page.text, page.title);
  const districts = parseDistricts(page.text, page.title).slice(0, 6);
  for (let k = 0; k < districts.length; k += 3) {
    const dps = await Promise.all(districts.slice(k, k + 3).map((d) => wvPage(d).catch(() => null)));
    for (const dp of dps) if (dp) listings.push(...parseListings(dp.text, dp.title));
  }
  return { listings, title: page.title };
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const DEAD_KEY = /^(disused|abandoned|was|demolished|removed|razed):(amenity|tourism|shop|leisure|historic|craft)$/;
const isDead = (t) => (Object.keys(t).some((k) => DEAD_KEY.test(k)) && !t.amenity && !t.tourism && !t.shop && !t.leisure)
  || t.disused === "yes" || /^(closed|off)$/i.test(t.opening_hours || "");
const osmNames = (t) => [t.name, t["name:en"], t["name:bg"], t.alt_name, t.official_name, t.int_name, t.short_name, t["was:name"], t.old_name].filter(Boolean);
const osmLL = (e) => ({ lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon });

async function osmLookup(targets, center, radius, stop) {
  // Обекти с координати: търсене в радиус 500 м около тях (леко за сървъра); без координати — в целия град.
  const clauses = [];
  const near = targets.filter((t) => t.lat != null), far = targets.filter((t) => t.lat == null);
  const both = (rx, at) => `nwr[~"^(name|name:en|name:bg|alt_name|official_name|int_name|short_name)$"~"${rx}",i]${at};
    nwr[~"^(disused|abandoned|was|demolished|removed|razed):(amenity|tourism|shop|leisure|historic)$"~"."][~"^(name|was:name|old_name)$"~"${rx}",i]${at};`;
  for (const t of near.slice(0, 40)) {
    const tk = keyTokens(t.names, stop);
    if (tk.length) clauses.push(both(tk.join("|"), `(around:500,${t.lat},${t.lon})`));
  }
  const farTokens = [...new Set(far.flatMap((t) => keyTokens(t.names, stop)))].slice(0, 30);
  if (farTokens.length) clauses.push(both(farTokens.join("|"), `(around:${Math.round(radius)},${center.lat},${center.lon})`));
  const q = `[out:json][timeout:25];(
    ${clauses.join("\n")}
    nwr["tourism"="information"]["information"="office"](around:6000,${center.lat},${center.lon});
  ); out center meta 500;`;
  const els = await overpass(q);
  return els.map((e) => {
    const t = e.tags || {};
    const checked = /^\d{4}/.test(t.check_date || t.survey_date || "") ? +(t.check_date || t.survey_date).slice(0, 4) : null;
    return { ...osmLL(e), tags: t, year: Math.max(checked || 0, e.timestamp ? +e.timestamp.slice(0, 4) : 0) || null, checked, url: `https://www.openstreetmap.org/${e.type}/${e.id}` };
  });
}

// OSM opening_hours → затворено ли е в даден ден от седмицата (само при ясни правила по дни).
const OSM_DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
function osmClosedOn(oh, wd) {
  if (!oh || /24\/7|PH|SH|week|easter|sunrise|sunset|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b|\d{4}|"/.test(oh)) return false;
  const open = new Set();
  for (const rule of oh.split(/;|\|\|/).map((r) => r.trim()).filter(Boolean)) {
    const m = /^((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?(?:,(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)*)\b(.*)$/.exec(rule);
    if (!m) return false;                       // правило без дни (напр. „10:00-18:00“) → всеки ден
    const days = new Set();
    for (const part of m[1].split(",")) {
      const [a, b] = part.split("-").map((d) => OSM_DAYS.indexOf(d));
      for (let d = a; ; d = (d + 1) % 7) { days.add(d); if (d === (b ?? a)) break; }
    }
    const isOff = /\b(off|closed)\b/i.test(m[2]);
    days.forEach((d) => (isOff ? open.delete(d) : open.add(d)));   // по-късните правила са с предимство
  }
  return !open.has(wd);
}

async function nominatimLookup(targets, cityEn) {
  const out = [];
  for (const t of targets.slice(0, 10)) {
    try {
      const d = await politeNominatim(`https://nominatim.openstreetmap.org/search?q=${enc(`${t.names[0]}, ${cityEn}`)}&format=jsonv2&limit=1&extratags=1&namedetails=1`);
      for (const x of d) out.push({ lat: +x.lat, lon: +x.lon, tags: { ...(x.extratags || {}), ...(x.namedetails || {}), name: x.namedetails?.name || x.name || "" }, year: null, url: `https://www.openstreetmap.org/${x.osm_type}/${x.osm_id}` });
    } catch { /* пропуск */ }
  }
  return out;
}

async function wikidataFacts(qids) {
  if (!qids.length) return {};
  const q = `SELECT ?q ?site ?phone ?closed ?dissolved ?stateLabel WHERE { VALUES ?q { ${qids.map((x) => "wd:" + x).join(" ")} }
    OPTIONAL { ?q wdt:P856 ?site } OPTIONAL { ?q wdt:P1329 ?phone } OPTIONAL { ?q wdt:P3999 ?closed } OPTIONAL { ?q wdt:P576 ?dissolved }
    OPTIONAL { ?q wdt:P5817 ?state. ?state rdfs:label ?stateLabel FILTER(lang(?stateLabel)="en") } }`;
  const d = await fetchJSON(`https://query.wikidata.org/sparql?format=json&query=${enc(q)}`, { timeout: 30000 });
  const out = {};
  for (const b of d.results.bindings) {
    const id = b.q.value.split("/").pop();
    const o = out[id] ||= { site: "", phone: "", closed: "", dissolved: "", state: "" };
    o.site ||= b.site?.value || ""; o.phone ||= b.phone?.value || "";
    o.closed ||= b.closed?.value?.slice(0, 10) || ""; o.dissolved ||= b.dissolved?.value?.slice(0, 10) || ""; o.state ||= b.stateLabel?.value || "";
  }
  return out;
}

function best(it, cands, namesOf, stop) {
  let top = null;
  for (const c of cands) {
    const s = nameScore(it.names, namesOf(c), stop);
    if (s < 0.34) continue;
    const dist = it.lat != null && c.lat != null ? haversineKm(it, c) : null;
    if (dist != null && dist > 15) continue;
    const ok = s >= 0.75 || (s >= 0.5 && (dist == null || dist < 3)) || (dist != null && dist < 0.4);
    if (!ok) continue;
    const rank = s - (dist ?? 1) * 0.02;
    if (!top || rank > top.rank) top = { c, s, rank };
  }
  return top;
}

// ---------- 3) извод от източниците ----------
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const MON_RX = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*[-–]\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/gi;
function seasonNote(text, date) {
  if (!text || !date) return null;
  const m = parseDate(date).getMonth();
  const ranges = [...text.matchAll(MON_RX)];
  if (ranges.length === 1 && !/otherwise|rest of (the )?year|else/i.test(text)) {
    const a = MON[ranges[0][1].toLowerCase()], b = MON[ranges[0][2].toLowerCase()];
    const inside = a <= b ? m >= a && m <= b : m >= a || m <= b;
    if (!inside) return t("работи само в периода „{period}“", { period: bgText(ranges[0][0]) });
  }
  if (/closed (in|during|over) (the )?winter|winter closure|seasonal(ly)? closed/i.test(text) && [10, 11, 0, 1, 2].includes(m)) return t("затворено през зимния сезон");
  return null;
}

const CLOSED_TXT = /(permanently|temporarily) closed|closed (permanently|down|for (renovation|refurbishment|restoration))|has (now )?closed|no longer (open|operat)/i;

function findings(it, data, wd, plan) {
  const stop = new Set([...toks(it.city), ...toks(it.cityEn)]);
  const wvType = it.kind === "stay" ? ["sleep"] : it.kind === "food" ? ["eat", "drink"] : null;
  const wvM = best(it, data.listings.filter((l) => !wvType || wvType.includes(l.type)), (l) => [l.name, l.alt], stop);
  const live = data.osm.filter((e) => !(e.tags.tourism === "information" && e.tags.information === "office"));
  const osmM = best(it, live.filter((e) => !isDead(e.tags)), (e) => osmNames(e.tags), stop);
  const deadM = best(it, live.filter((e) => isDead(e.tags)), (e) => osmNames(e.tags), stop);
  const wv = wvM?.c, osm = osmM?.c, tg = osm?.tags || {};
  const qid = [tg.wikidata, wv?.wikidata].find((q) => /^Q\d+$/.test(q || ""));
  const w = qid ? wd[qid] : null;
  const cur = plan.countries.find((c) => c.code === it.code)?.info?.currencies?.[0];
  const f = { wv, osm, qid, contacts: {}, alive: [], closed: null };

  // цена: Wikivoyage (с година на редакцията) или OSM charge/fee с цифри
  if (wv?.price) {
    const obj = parsePrice(wv.price, cur);
    if (obj) f.price = { obj, year: wv.priceYear, text: wv.price, src: "Wikivoyage", url: wvUrl(wv.page) };
  }
  const osmCharge = [tg.charge, tg.fee].find((x) => /\d/.test(x || ""));
  if (!f.price && osmCharge) {
    const obj = parsePrice(osmCharge, cur);
    if (obj) f.price = { obj, year: osm.year, text: osmCharge, src: "OpenStreetMap", url: osm.url };
  }
  // работно време: OSM (по-често обновявано), после Wikivoyage
  if (tg.opening_hours && !/^(closed|off)$/i.test(tg.opening_hours)) f.hours = { text: tg.opening_hours, src: `OpenStreetMap${osm.year ? `, ${t("{y} г.", { y: osm.year })}` : ""}`, url: osm.url, osm: true };
  else if (wv?.hours) f.hours = { text: wv.hours, src: `Wikivoyage${wv.priceYear ? `, ${t("{y} г.", { y: wv.priceYear })}` : ""}`, url: wvUrl(wv.page) };
  // контакти
  f.contacts = {
    website: tg.website || tg["contact:website"] || w?.site || wv?.url || "",
    phone: tg.phone || tg["contact:phone"] || wv?.phone || w?.phone || "",
    email: tg.email || tg["contact:email"] || "",
    address: wv?.address || [tg["addr:street"], tg["addr:housenumber"], tg["addr:city"]].filter(Boolean).join(" "),
    osm: osm?.url || deadM?.c.url || "", wv: wv ? wvUrl(wv.page) : ""
  };
  // работи ли обектът
  const firstDate = it.dates.sort()[0] || plan.form.start;
  if (deadM && (!osmM || deadM.s > osmM.s + 0.1)) f.closed = { text: t("отбелязан като закрит в OpenStreetMap"), src: "OpenStreetMap", url: deadM.c.url };
  else if (tg.end_date && tg.end_date <= firstDate) f.closed = { text: t("закрит от {date} ({src})", { date: tg.end_date, src: "OpenStreetMap" }), src: "OpenStreetMap", url: osm.url };
  else if (w && (w.closed && w.closed <= firstDate || (it.kind !== "sight" && w.dissolved && w.dissolved <= firstDate)))
    f.closed = { text: t("закрит от {date} ({src})", { date: w.closed || w.dissolved, src: "Wikidata" }), src: "Wikidata", url: `https://www.wikidata.org/wiki/${qid}` };
  else if (w && /closed|demolish|disused|abandon|destroy|defunct/i.test(w.state)) f.closed = { text: t("състояние „{state}“ (Wikidata)", { state: w.state }), src: "Wikidata", url: `https://www.wikidata.org/wiki/${qid}` };
  else if (wv && CLOSED_TXT.test(wv.content || "")) f.closed = { text: t("по Wikivoyage обектът е {state}", { state: /temporar|renovation|refurbish|restor/i.test(CLOSED_TXT.exec(wv.content)[0]) ? t("временно затворен (ремонт)") : t("окончателно затворен") }), src: "Wikivoyage", url: wvUrl(wv.page) };
  if (osm) f.alive.push(`OpenStreetMap${osm.checked ? ` (${t("проверено на място {y} г.", { y: osm.checked })})` : osm.year ? ` (${t("обновено {y} г.", { y: osm.year })})` : ""}`);
  if (wv && wv.priceYear && wv.priceYear >= THIS_YEAR - 2) f.alive.push(`Wikivoyage (${t("{y} г.", { y: wv.priceYear })})`);
  if (w?.site && !osm && !wv) f.alive.push(t("Wikidata (официален сайт)"));
  f.season = seasonNote([tg.opening_hours, wv?.hours, wv?.content].filter(Boolean).join(" ; "), firstDate) || (tg.seasonal && tg.seasonal !== "no" && [10, 11, 0, 1, 2].includes(parseDate(firstDate).getMonth()) ? t("сезонен обект ({s})", { s: tg.seasonal }) : null);
  // алтернативи при закрит обект
  if (f.closed || f.season) {
    const want = it.kind === "stay" ? ["sleep"] : it.kind === "food" ? ["eat"] : ["see", "do"];
    f.alternatives = data.listings.filter((l) => want.includes(l.type) && l !== wv && !CLOSED_TXT.test(l.content || "") && (!wv?.tier || l.tier === wv.tier))
      .sort((a, b) => (it.lat != null && a.lat != null && b.lat != null ? haversineKm(it, a) - haversineKm(it, b) : (b.priceYear || 0) - (a.priceYear || 0))).slice(0, 3)
      .map((l) => ({ name: l.name, url: l.url || wvUrl(l.page), price: l.price, phone: l.phone }));
  }
  return f;
}

// Цена на настаняване от Wikivoyage обикновено е за стая/нощ → на човек/нощ.
function stayPerPerson(priceObj, year, text, code, plan) {
  const pn = priceNow(priceObj, year && year < THIS_YEAR ? year : null, code);
  if (!pn) return null;
  const n = plan.form.travellers.length, adults = plan.form.travellers.filter((x) => x.age >= 16).length || 1;
  const perPerson = /dorm|per person|pp\b|bed\b/i.test(text || "");
  const rooms = perPerson ? n : Math.max(1, Math.ceil(adults / 2));
  const k = perPerson ? 1 : rooms / n;
  return { pp: pn.eurToday * k, ppOld: pn.factor ? pn.eur * k : null };
}

// Цената е допълнена/заменена от проверен източник (вместо сравнение на текст).
function markPrice(v, src) { v.priceFixed = true; v.priceFixedSrc = src; v.fixed.push(t("цена ({src})", { src })); }

function finish(v) {
  v.state = v.closed ? "closed" : v.doubts.length ? "conflict" : v.missing.length ? "missing" : v.fixed.length ? "fixed" : "ok";
}

function applyRef(r, it, f, plan) {
  const { obj } = r, v = obj.verify, need = new Set(v.need);
  const date = r.type === "item" ? r.day.date : r.stop?.from;
  const code = it.code;
  v.contacts = f.contacts;
  v.alternatives = f.alternatives || [];
  const src = (x) => x && !v.sources.some((s) => s.url === x.url) && v.sources.push({ label: x.src, url: x.url });
  if (f.closed) { v.closed = true; v.notes.push(t("Вероятно закрит: {why}.", { why: f.closed.text })); src(f.closed); }
  if (f.season) v.doubts.push({ kind: "open", text: t("Според източниците {season} — вероятно затворено на {date}.", { season: f.season, date }) });

  // цена
  const isStayObj = r.type === "stay";
  const hadPrice = isStayObj ? obj.perPersonNight != null : obj.priceEur != null || !!obj.priceObj;
  if (f.price) {
    const newer = !obj.priceYear || !f.price.year || f.price.year >= obj.priceYear;
    const canReplace = need.has("price") && (!hadPrice || newer);
    if (isStayObj || r.kind === "stay") {
      const sp = stayPerPerson(f.price.obj, f.price.year, f.price.text, code, plan);
      const nights = isStayObj ? r.stop.nights : (plan.stops.find((s) => s.city.name === r.day.city)?.nights || 1);
      if (sp && canReplace) {
        v.before = hadPrice ? money(isStayObj ? obj.perPersonNight : obj.priceEur, code) : null;
        if (isStayObj) {
          obj.perPersonNight = sp.pp; obj.total = sp.pp * plan.form.travellers.length * Math.max(1, nights); obj.taxes = null;
          obj.price = f.price.text; obj.priceYear = f.price.year; obj.now = sp.ppOld ? { factor: sp.pp / sp.ppOld } : null;
        } else {
          obj.priceEur = sp.pp * Math.max(1, nights); obj.priceObj = null; obj.priceOld = undefined; obj.priceYear = f.price.year; obj.priceText = `${f.price.src}: ${f.price.text}`;
        }
        markPrice(v, `${f.price.src}${f.price.year ? `, ${t("{y} г.", { y: f.price.year })}` : ""}`); src(f.price);
      } else if (sp && hadPrice && !need.has("price")) {
        const ai = isStayObj ? obj.perPersonNight : obj.priceEur / Math.max(1, nights);
        if (ai > 0 && (sp.pp / ai > 1.8 || sp.pp / ai < 0.5)) { v.doubts.push({ kind: "price", text: t("Несъответствие в цената: {src} посочва ≈ {price} на човек/нощ.", { src: `${f.price.src}${f.price.year ? ` (${t("{y} г.", { y: f.price.year })})` : ""}`, price: money(sp.pp, code) }) }); src(f.price); }
      }
    } else {
      const pn = priceNow(f.price.obj, f.price.year && f.price.year < THIS_YEAR ? f.price.year : null, code);
      if (pn && canReplace) {
        v.before = hadPrice ? money(obj.priceEur, code, obj.priceObj) : null;
        obj.priceObj = f.price.obj; obj.priceYear = f.price.year; obj.priceEur = pn.eurToday; obj.priceOld = pn.factor ? pn.eur : undefined; obj.priceText = `${f.price.src}: ${f.price.text}`;
        markPrice(v, `${f.price.src}${f.price.year ? `, ${t("{y} г.", { y: f.price.year })}` : ""}`); src(f.price);
      } else if (pn && hadPrice && !need.has("price") && obj.priceEur > 0 && (pn.eurToday / obj.priceEur > 1.8 || pn.eurToday / obj.priceEur < 0.5)) {
        v.doubts.push({ kind: "price", text: t("Несъответствие в цената: {src} посочва {price}.", { src: `${f.price.src}${f.price.year ? ` (${t("{y} г.", { y: f.price.year })})` : ""}`, price: money(pn.eurToday, code) }) }); src(f.price);
      }
    }
  }
  if (need.has("price") && !v.priceFixed) v.missing.push("price");

  // работно време
  if (need.has("hours")) {
    if (f.hours) { v.before ||= obj.hours ? t("часове: {h}", { h: obj.hours }) : null; obj.hours = f.hours.text; v.fixed.push(t("работно време ({src})", { src: f.hours.src })); src(f.hours); }
    else v.missing.push("hours");
  }
  const hoursNow = f.hours?.text || obj.hours;
  const wd = date ? parseDate(date).getDay() : null;
  if (date && r.kind !== "stay" && (f.hours?.osm ? osmClosedOn(hoursNow, wd) : closedDays(hoursNow).has(wd))) {
    v.doubts.push({ kind: "open", text: t("Според работното време („{hours}“) обектът е затворен в {day} — проверете или сменете деня.", { hours: bgText(hoursNow), day: weekday(date) }) });
  }

  // дали работи
  if (need.has("open") && !v.closed) {
    if (f.alive.length) v.confirmed.push(t("обектът съществува според {src}", { src: f.alive.join(", ") }));
    else v.missing.push("open");
  }
  if (!obj.url && f.contacts.website) { obj.url = f.contacts.website; v.fixed.push(t("официален сайт")); }
  finish(v);
}

// ---------- публичен интерфейс ----------
// only: (обект) => true/false — проверяват се само съответните обекти (напр. данните от AI в маршрут от онлайн данни).
export async function verifyPlan(plan, onStatus = () => {}, { only } = {}) {
  const { targets, others } = collect(plan, only);
  const warn = (m) => plan.warnings.push(t("Проверка на данните: {msg}", { msg: m }));
  const byCity = new Map();
  for (const t of targets) (byCity.get(t.cityEn) || byCity.set(t.cityEn, []).get(t.cityEn)).push(t);
  const cityInfo = {};
  const used = new Set();
  for (const [cityEn, ts] of byCity) {
    onStatus(t("Проверка на данните от AI: {city} ({n} обекта)…", { city: ts[0].city, n: ts.length }));
    const stop = new Set([...toks(ts[0].city), ...toks(cityEn)]);
    const { listings, title } = await wvListings(cityEn).catch((e) => { warn(`Wikivoyage (${cityEn}): ${e.message}`); return { listings: [], title: null }; });
    if (listings.length) used.add("Wikivoyage");
    const pts = ts.filter((t) => t.lat != null);
    let center = pts.length ? { lat: median(pts.map((p) => p.lat)), lon: median(pts.map((p) => p.lon)) } : null;
    if (!center) {
      const lp = listings.filter((l) => l.lat != null);
      center = lp.length ? { lat: median(lp.map((l) => l.lat)), lon: median(lp.map((l) => l.lon)) } : await geocode(cityEn, ts[0].code).catch(() => null);
    }
    let osm = [];
    if (center) {
      const radius = Math.min(30000, Math.max(6000, Math.max(0, ...pts.map((p) => haversineKm(center, p))) * 1000 + 3000));
      osm = await osmLookup(ts, center, radius, stop).then((x) => { used.add("OpenStreetMap"); return x; }).catch(async (e) => {
        warn(`${e.message} ${t("Използван е Nominatim.")}`);
        const alt = await nominatimLookup(ts, cityEn);
        if (alt.length) used.add("Nominatim (OpenStreetMap)");
        return alt;
      });
    }
    cityInfo[ts[0].city] = { wv: title ? wvUrl(title) : "", offices: osm.filter((e) => e.tags.tourism === "information" && e.tags.information === "office").slice(0, 3)
      .map((e) => ({ name: e.tags.name || t("Туристически информационен център"), phone: e.tags.phone || e.tags["contact:phone"] || "", website: e.tags.website || e.tags["contact:website"] || "", email: e.tags.email || e.tags["contact:email"] || "", hours: e.tags.opening_hours || "", url: e.url })) };
    // Wikidata: официален сайт, телефон, дата на закриване
    const data = { listings, osm };
    const pre = ts.map((t) => ({ t, f: findings(t, data, {}, plan) }));
    const qids = [...new Set(pre.map((x) => x.f.qid).filter(Boolean))].slice(0, 150);
    const wd = await wikidataFacts(qids).then((x) => { if (qids.length) used.add("Wikidata"); return x; }).catch((e) => { warn(`Wikidata: ${e.message}`); return {}; });
    for (const { t } of pre) {
      const f = findings(t, data, wd, plan);
      for (const r of t.refs) applyRef(r, t, f, plan);
    }
  }
  for (const o of others) { o.obj.verify.missing = [...o.obj.verify.need]; o.obj.verify.contacts = {}; finish(o.obj.verify); }
  plan.verify = { done: true, cityInfo, sources: [...used], targets, others, ai: null, manual: plan.verify?.manual || [] };
  return plan.verify;
}

const allRefs = (plan) => [...(plan.verify?.targets || []).flatMap((t) => t.refs.map((r) => ({ ...r, t }))), ...(plan.verify?.others || [])];

// Пропуски, които остават след отворените източници → за целева AI проверка.
export function openGaps(plan) {
  const seen = new Set();
  return allRefs(plan).filter((r) => {
    const v = r.obj.verify;
    if (!v || v.closed || !(v.missing.length || v.doubts.length)) return false;
    if (seen.has(r.obj)) return false;
    seen.add(r.obj);
    return true;
  }).slice(0, 30);
}

export async function aiVerify(plan, ask, onStatus = () => {}) {
  const gaps = openGaps(plan);
  if (!gaps.length) return 0;
  const f = plan.form;
  const country = (code) => enCountry(code || f.dests[0].code);
  const NEED_EN = { price: "price", hours: "opening hours on the visit day", open: "whether it is open on the date", schedule: "schedule and price" };
  const KIND_EN = { sight: "sight", food: "restaurant/eatery", stay: "accommodation", tour: "tour/guide", transit: "transport", flight: "flight" };
  const lines = gaps.map((g, i) => {
    const v = g.obj.verify;
    const need = [...new Set([...v.missing, ...v.doubts.map((d) => d.kind)])];
    const what = g.kind === "flight" ? `flight ${g.from} → ${g.to} (${g.name || "any airline"})` : g.type === "transfer" ? `${g.name || "transport"} ${g.from} → ${g.to}`
      : !PLACES.includes(g.kind) ? `${KIND_EN[g.kind] || g.kind} "${g.name || g.obj.title}", ${g.cityEn || ""} (${country(g.code)})`
      : `${KIND_EN[g.kind] || g.kind} "${(g.t?.names || [g.name]).join(" / ")}", ${g.t?.cityEn || g.cityEn || ""} (${country(g.t?.code || g.code)})`;
    const date = g.type === "stay" ? `${g.stop.from} – ${g.stop.to}` : g.day?.date || g.date || "";
    return `${i + 1}. id="g${i}" | ${what} | date: ${date} | need: ${need.map((k) => k === "price" && g.kind === "stay" ? "price per person per night" : k === "price" && ["flight", "transit"].includes(g.kind) ? "ticket price for 1 adult" : NEED_EN[k] || k).join(", ")}${v.doubts.length ? ` | doubt: ${v.doubts.map((d) => d.text).join(" ")}` : ""}`;
  });
  const sys = `You are a fact-checker for travel itineraries. Use web search to check ONLY the listed fields. Prefer the official website of the place/operator, then Google Maps, Booking.com, Tripadvisor and official tourism sites. Do NOT invent: if there is no reliable, current source, return null for the field. Every result MUST have "source_url" — the specific page the information comes from. All human-readable text (hours, note) in ${langName()}. Answer ONLY with one valid JSON object, no markdown.`;
  const user = `Today: ${new Date().toISOString().slice(0, 10)}. Travellers: ${f.travellers.length} (ages: ${f.travellers.map((x) => x.age).join(", ")}).
Check:
${lines.join("\n")}

Format: {"results":[{"id":"g0","price_local":null,"price_currency":"ISO code","price_eur":null,"hours":"opening hours on the visit day or null","open":true,"note":"short note (e.g. closed for renovation until …)","phone":"","website":"","source_url":"https://…"}]}
"open": true = open on the date; false = closed on the date; null = unknown.`;
  onStatus(t("Целева AI проверка на {n} липсващи/съмнителни данни (с уеб търсене)…", { n: gaps.length }));
  const res = await ask(sys, user, onStatus);
  let fixedCount = 0;
  for (const r of res.results || []) {
    const g = gaps[+String(r.id || "").replace(/\D/g, "")];
    if (!g || !/^https?:\/\//.test(r.source_url || "")) continue;
    let host; try { host = new URL(r.source_url).host.replace(/^www\./, ""); } catch { continue; }
    const v = g.obj.verify, o = g.obj, code = g.t?.code || g.code;
    const label = t("AI уеб търсене: {host}", { host });
    if (!v.sources.some((s) => s.url === r.source_url)) v.sources.push({ label: host, url: r.source_url });
    const local = r.price_local != null && !isNaN(+r.price_local) && /^[A-Z]{3}$/.test(r.price_currency || "") ? { amount: +r.price_local, currency: r.price_currency } : null;
    const eur = r.price_eur != null && !isNaN(+r.price_eur) ? +r.price_eur : local ? toEUR(local) : null;
    if (eur != null && (v.missing.includes("price") || v.doubts.some((d) => d.kind === "price"))) {
      if (g.kind === "flight" || g.kind === "transit") { o.price_eur = eur; o.priceSource = label; }
      else if (g.type === "stay") { o.perPersonNight = eur; o.total = eur * f.travellers.length * Math.max(1, g.stop.nights); o.taxes = null; o.price = `${label}`; o.priceYear = THIS_YEAR; o.now = null; }
      else if (g.kind === "stay") { const nights = plan.stops.find((s) => s.city.name === g.day.city)?.nights || 1; o.priceEur = eur * nights; o.priceObj = null; o.priceOld = undefined; o.priceYear = THIS_YEAR; o.priceText = label; }
      else { o.priceEur = eur; o.priceObj = local; o.priceOld = undefined; o.priceYear = THIS_YEAR; o.priceText = label; }
      v.missing = v.missing.filter((k) => k !== "price"); v.doubts = v.doubts.filter((d) => d.kind !== "price"); markPrice(v, label); fixedCount++;
    }
    if (r.hours && v.missing.includes("hours")) { o.hours = r.hours; v.missing = v.missing.filter((k) => k !== "hours"); v.fixed.push(t("работно време ({src})", { src: label })); fixedCount++; }
    if (r.open === false) { v.closed = true; v.notes.push(t("Вероятно затворено: {note} ({host}).", { note: r.note || t("по данни от"), host })); fixedCount++; }
    else if (r.open === true && (v.missing.includes("open") || v.doubts.some((d) => d.kind === "open"))) {
      v.missing = v.missing.filter((k) => k !== "open"); v.doubts = v.doubts.filter((d) => d.kind !== "open");
      v.confirmed.push(t("работи на датата ({src})", { src: label })); fixedCount++;
    }
    if (r.website && !o.url && g.kind !== "flight" && g.kind !== "transit") o.url = r.website;
    v.contacts = { ...v.contacts, website: v.contacts?.website || r.website || "", phone: v.contacts?.phone || r.phone || "" };
    if (r.note && r.open !== false) v.notes.push(`${r.note} (${host})`);
    finish(v);
  }
  plan.verify.ai = { checked: gaps.length, fixed: fixedCount };
  return fixedCount;
}

// ---------- маршрут от онлайн данни: AI замества липсващите / остарелите данни ----------
const PER_DAY = { relaxed: 2, balanced: 3, packed: 4 };
const num = (x) => (x === null || x === undefined || x === "" || isNaN(+x) ? null : +x);
const mealOf = (it) => it.meal || (it.time < 10.5 * 60 ? "breakfast" : it.time < 16 * 60 ? "lunch" : "dinner");
const stopOf = (plan, day) => (plan.stops || []).find((s) => s.city.name === day.city && s.from <= day.date && s.to >= day.date) || (plan.stops || []).find((s) => s.city.name === day.city);

// Колко забележителности се побират в деня (пристигане/заминаване — по-малко).
function sightTarget(plan, day, idx) {
  const per = PER_DAY[plan.form.pace] || 3;
  const items = day.items;
  const travel = items.filter((i) => ["flight", "car"].includes(i.kind) || (i.kind === "transit" && i.end != null && !i.inTicket));
  const last = idx === plan.days.length - 1;
  if (last && items.some((i) => i.kind === "flight")) return 0;
  if (last) return Math.min(per, 1);
  if (!travel.length) return per;
  const arr = Math.max(...travel.map((i) => (i.end ?? i.time) % 1440));
  return arr < 12 * 60 ? per - 1 : arr < 16 * 60 ? 1 : 0;
}

export function liveGaps(plan) {
  if (plan.source !== "live") return [];
  const f = plan.form, gaps = [];
  const old = THIS_YEAR - 3;
  plan.days.forEach((d, idx) => {
    const sights = d.items.filter((i) => i.kind === "sight").length;
    const want = sightTarget(plan, d, idx) - sights;
    if (want > 0) gaps.push({ type: "sights", day: d, count: want });
    for (const it of d.items) {
      if (it.kind === "food" && it.free) { gaps.push({ type: "meal", day: d, item: it, meal: mealOf(it) }); continue; }
      if (skipItem(it) || !["sight", "food"].includes(it.kind)) continue;
      const need = [];
      if (it.kind === "sight" && it.priceEur == null && !it.priceObj) need.push("price");
      if (it.kind === "food" && it.priceEur == null) need.push("price");
      if (it.priceYear && it.priceYear < old && !need.includes("price")) need.push("price");
      if (it.kind === "sight" && !it.hours) need.push("hours");
      if (need.length) gaps.push({ type: "info", day: d, obj: it, kind: it.kind, need });
    }
  });
  for (const s of plan.stops || []) {
    if (!(s.nights > 0)) continue;
    if (!s.stay?.length) gaps.push({ type: "stay", stop: s });
    else if (s.stay[0].perPersonNight == null || (s.stay[0].priceYear && s.stay[0].priceYear < old)) gaps.push({ type: "info", stop: s, obj: s.stay[0], kind: "stay", need: ["price"] });
  }
  if (f.transport !== "car") for (const tr of plan.transfers || []) if (!tr.transit?.length && !tr.options?.length) gaps.push({ type: "transit", tr });
  return gaps;
}

function gapLine(plan, g, i) {
  const cityOf = (d) => { const s = d && stopOf(plan, d); return s ? `${s.city.page || s.city.name}${s.city.local ? ` / ${s.city.local}` : ""} (${enCountry(s.code)})` : ""; };
  const ll = (o) => (o?.lat != null && isFinite(o.lat) ? ` @${(+o.lat).toFixed(4)},${(+o.lon).toFixed(4)}` : "");
  const id = `id="g${i}"`;
  if (g.type === "sights") {
    const s = stopOf(plan, g.day);
    const busy = g.day.items.filter((x) => x.kind !== "free").map((x) => `${String(Math.floor(x.time / 60)).padStart(2, "0")}:${String(Math.round(x.time % 60)).padStart(2, "0")}${x.end ? `-${String(Math.floor(x.end / 60) % 24).padStart(2, "0")}:${String(Math.round(x.end % 60)).padStart(2, "0")}` : ""} ${x.kind}`).join(", ");
    return `${id} | ADD ${g.count} sight(s) | ${cityOf(g.day)}${ll(s?.city)} | date ${g.day.date} | already busy: ${busy || "nothing"}`;
  }
  if (g.type === "meal") return `${id} | ${g.meal.toUpperCase()} place (restaurant${plan.form.food.mode !== "restaurants" && g.meal === "lunch" ? " or supermarket" : ""}) | ${cityOf(g.day)}${ll(g.item) || ll(stopOf(plan, g.day)?.city)} | date ${g.day.date} at ${String(Math.floor(g.item.time / 60)).padStart(2, "0")}:00`;
  if (g.type === "stay") return `${id} | ACCOMMODATION | ${g.stop.city.page || g.stop.city.name} (${enCountry(g.stop.code)})${ll(g.stop.city)} | ${g.stop.from} → ${g.stop.nights} night(s)`;
  if (g.type === "transit") return `${id} | PUBLIC TRANSPORT options | ${g.tr.fromPt?.page || g.tr.from} → ${g.tr.toPt?.page || g.tr.to} (${enCountry(g.tr.code)}) | date ${g.tr.date}`;
  const o = g.obj, where = g.day ? cityOf(g.day) : `${g.stop.city.page || g.stop.city.name} (${enCountry(g.stop.code)})`;
  return `${id} | FILL ${g.need.map((k) => (k === "price" && g.kind === "stay" ? "price per person per night" : k === "price" ? "price (1 adult)" : "opening hours")).join(" + ")} | ${g.kind} "${[o.name, o.nameLocal, cleanTitle(o.title || o.name)].filter(Boolean).filter((x, j, a) => a.indexOf(x) === j).join(" / ")}" | ${where}${ll(o)}${g.day ? ` | date ${g.day.date}` : ""}`;
}

function aiPriceOf(r, code) {
  const local = num(r.price_local), cur = String(r.price_currency || "").toUpperCase();
  const priceObj = local != null && /^[A-Z]{3}$/.test(cur) ? { amount: local, currency: cur } : null;
  const year = num(r.price_year);
  let eur = num(r.price_eur);
  let old;
  if (priceObj && year && year < THIS_YEAR) { const pn = priceNow(priceObj, year, code); if (pn?.factor) { eur = pn.eurToday; old = pn.eur; } }
  if (eur == null && priceObj) eur = toEUR(priceObj);
  return { priceEur: eur, priceObj, priceYear: year, priceOld: old };
}

// Свободен интервал за нова точка в деня (не застъпва храненията, полетите и т.н.).
function freeSlot(items, want, dur) {
  const busy = items.filter((x) => x.kind !== "free" && !x.logistic).map((x) => [x.time, x.end ?? x.time + (x.kind === "food" ? 60 : 30)]).sort((a, b) => a[0] - b[0]);
  let t0 = Math.max(9 * 60, want ?? 9 * 60);
  for (let guard = 0; guard < 30; guard++) {
    const clash = busy.find(([a, b]) => t0 < b && t0 + dur > a);
    if (!clash) return t0 <= 21 * 60 ? t0 : null;
    t0 = clash[1] + 15;
  }
  return null;
}

function applyFill(plan, g, r) {
  const AI = t("AI (непотвърдено)");
  const f = plan.form;
  let n = 0;
  if (g.type === "sights" && Array.isArray(r.sights)) {
    const d = g.day, s = stopOf(plan, d);
    const usedNames = new Set(plan.days.flatMap((x) => x.items.filter((i) => i.kind === "sight").map((i) => norm(i.name || i.title))));
    for (const x of r.sights.slice(0, g.count)) {
      if (!x?.name || usedNames.has(norm(x.name))) continue;
      const want = toMins(x.time), endM = toMins(x.end);
      const dur = endM && want && endM > want ? endM - want : 90;
      const time = freeSlot(d.items, want, dur);
      if (time == null) break;
      const freeIdx = d.items.findIndex((i) => i.kind === "free");
      if (freeIdx >= 0) d.items.splice(freeIdx, 1);
      const lat = num(x.lat), lon = num(x.lon);
      d.items.push({ time, end: time + dur, kind: "sight", title: x.name, name: x.name, nameLocal: x.name_local || "", place: d.city, lat, lon,
        sightKind: x.sight_type || "other", hours: x.hours || "", ...aiPriceOf(x, d.code), priceText: AI, desc: x.description || "", url: x.url || "",
        confidence: String(x.confidence || "low").toLowerCase(), fromAI: true, links: placeLinks(x.name, s?.city.name || d.city, lat, lon).slice(0, 2) });
      usedNames.add(norm(x.name));
      n++;
    }
    d.items.sort((a, b) => a.time - b.time);
  } else if (g.type === "meal" && r.place?.name) {
    const it = g.item, x = r.place, lat = num(x.lat), lon = num(x.lon);
    const prefix = /^([^:]{2,24}):/.exec(it.title || "")?.[1];
    Object.assign(it, { title: prefix ? `${prefix}: ${x.name}` : x.name, name: x.name, nameLocal: x.name_local || "", place: x.address || it.place || "", lat, lon,
      ...aiPriceOf(x, g.day.code), priceText: AI, estimated: false, hours: x.hours || "", url: x.url || "", desc: x.description || "",
      note: x.cuisine ? t("Кухня: {c}", { c: x.cuisine }) : "", free: false, fromAI: true, confidence: String(x.confidence || "low").toLowerCase(),
      links: placeLinks(x.name, g.day.city, lat, lon).slice(0, 3) });
    if (it.priceEur == null) it.priceEur = null;
    n++;
  } else if (g.type === "stay" && r.stay?.name) {
    const s = g.stop, x = r.stay, lat = num(x.lat), lon = num(x.lon), pp = num(x.price_per_person_night_eur);
    const h = { name: x.name, nameLocal: x.name_local || "", kind: x.type || f.stayTypes[0] || "hotel", stars: x.stars || "", checkinTime: x.checkin_time || "14:00", checkoutTime: x.checkout_time || "11:00",
      perPersonNight: pp, total: pp == null ? null : pp * f.travellers.length * s.nights, amenities: Array.isArray(x.amenities) ? x.amenities : [], url: x.url || "", lat, lon,
      price: AI, priceYear: num(x.price_year) || THIS_YEAR, fromAI: true, confidence: String(x.confidence || "low").toLowerCase(), links: placeLinks(x.name, s.city.name, lat, lon).slice(0, 2) };
    s.stay = [h];
    const d = plan.days.find((x2) => x2.date === s.from && x2.city === s.city.name) || plan.days.find((x2) => x2.city === s.city.name);
    if (d) {
      let ci = d.items.find((i) => i.kind === "stay" && !i.logistic && i.lat == null && !i.free);
      if (!ci) { ci = { time: freeSlot(d.items, 15 * 60, 30) ?? 15 * 60, end: null, kind: "stay" }; d.items.push(ci); }
      Object.assign(ci, { title: t("Настаняване: {name}", { name: x.name }), name: x.name, nameLocal: h.nameLocal, place: s.city.name, lat, lon, url: h.url,
        priceEur: pp == null ? null : pp * s.nights, priceText: AI, fromAI: true, confidence: h.confidence, note: t("Настаняване от {time}", { time: h.checkinTime }) });
      d.items.sort((a, b) => a.time - b.time);
    }
    n++;
  } else if (g.type === "transit" && Array.isArray(r.options) && r.options.length) {
    g.tr.options = r.options.slice(0, 4).map((o) => ({ mode: o.mode || "", operator: o.operator || "", dep: o.dep || "", arr: o.arr || "", price_eur: num(o.price_eur), ticket: o.ticket || "", url: o.url || "", fromAI: true, priceSource: AI }));
    n++;
  } else if (g.type === "info") {
    const o = g.obj, code = g.day?.code || g.stop?.code;
    let did = false;
    if (g.need.includes("price")) {
      if (g.kind === "stay") {
        const pp = num(r.price_eur);
        if (pp != null) { o.perPersonNight = pp; o.total = pp * f.travellers.length * Math.max(1, g.stop.nights); o.taxes = null; o.price = AI; o.priceYear = num(r.price_year) || THIS_YEAR; o.now = null; did = true;
          const ci = plan.days.flatMap((d) => d.items).find((i) => i.kind === "stay" && !i.logistic && (i.name === o.name || (i.title || "").includes(o.name)));
          if (ci) { ci.priceEur = pp * Math.max(1, g.stop.nights); ci.priceText = AI; ci.fromAI = true; } }
      } else {
        const p = aiPriceOf(r, code);
        if (p.priceEur != null) { Object.assign(o, p, { priceText: AI, estimated: false }); did = true; }
      }
    }
    if (g.need.includes("hours") && r.hours) { o.hours = r.hours; did = true; }
    if (!o.url && r.url) o.url = r.url;
    if (did) { o.fromAI = true; o.confidence = String(r.confidence || "low").toLowerCase(); n++; }
  }
  return n;
}

// ask(sys, user, onStatus) → разчетен JSON (askAI от ai.js). Не хвърля грешка при частичен неуспех.
export async function aiFillLive(plan, ask, onStatus = () => {}) {
  const gaps = liveGaps(plan);
  plan.aiFill = { gaps: gaps.length, filled: 0 };
  if (!gaps.length) return 0;
  const f = plan.form;
  const trav = f.travellers.map((x) => `${x.age ?? "?"}y${x.student ? " student" : ""}${x.pensioner ? " pensioner" : ""}${x.refugee ? " refugee" : ""}${x.disabled ? " disabled" : ""}`).join(", ");
  const sys = `You complete gaps in a travel itinerary built from open data. Return ONLY one valid JSON object, no markdown. All human-readable text (description, hours, cuisine, ticket) in ${langName()}; "name" in the common ${langName()} or international form, "name_local" in the original language. Use real, currently operating places only; do not invent prices, hours or URLs — use null when unsure and set "confidence": "low". "confidence": "high" only if you are sure the data are current. Times "HH:MM" local; hours like "Mo–Fr 09:00–18:00". Prices: local currency in "price_local" + ISO "price_currency" and EUR in "price_eur"; "price_year" = year of the price.`;
  const schema = `{"results":[{"id":"g0",
 "sights":[{"name":"","name_local":"","lat":0,"lon":0,"time":"HH:MM","end":"HH:MM","price_local":null,"price_currency":"","price_eur":null,"price_year":${THIS_YEAR},"hours":"","url":"official site","description":"1–2 sentences","sight_type":"museum|religious|castle|history|nature|view|beach|market|entertainment|other","confidence":"high|medium|low"}],
 "place":{"name":"","name_local":"","address":"","lat":0,"lon":0,"price_local":null,"price_currency":"","price_eur":null,"price_year":${THIS_YEAR},"hours":"","url":"","description":"","cuisine":"","confidence":"low"},
 "stay":{"name":"","name_local":"","type":"${f.stayTypes.join("|")}","stars":0,"lat":0,"lon":0,"price_per_person_night_eur":null,"price_year":${THIS_YEAR},"checkin_time":"","checkout_time":"","url":"","amenities":[],"confidence":"low"},
 "price_local":null,"price_currency":"","price_eur":null,"price_year":${THIS_YEAR},"hours":null,"url":"","confidence":"low",
 "options":[{"mode":"train|bus|ferry|…","operator":"","dep":"HH:MM","arr":"HH:MM","price_eur":null,"ticket":"cheapest ticket/pass for these travellers","url":""}]}]}
Fill only the keys relevant to each gap type: ADD → "sights" (exactly the requested count, distinct from the itinerary, near the city, fitting the free time), MEAL → "place", ACCOMMODATION → "stay", FILL → the flat price/hours keys (for accommodation "price_eur" = per person per night), PUBLIC TRANSPORT → "options".`;
  const ctx = `Today: ${new Date().toISOString().slice(0, 10)}. Budget class: ${f.budget}. Pace: ${f.pace} (${PER_DAY[f.pace]} sights/day). Sight types preferred: ${f.sightKinds.join(", ") || "any"}. Food: ${f.food.mode}; diet: ${f.food.prefs.join(", ") || "none"}; near ${f.food.near}. Stay types: ${f.stayTypes.join(", ")}. Travellers: ${trav}.
Sights already in the itinerary (do not repeat): ${[...new Set(plan.days.flatMap((d) => d.items.filter((i) => i.kind === "sight").map((i) => i.name || i.title)))].slice(0, 60).join("; ") || "none"}.`;
  const batches = gaps.length > 40 ? [gaps.slice(0, Math.ceil(gaps.length / 2)), gaps.slice(Math.ceil(gaps.length / 2))] : [gaps];
  onStatus(t("Непълни онлайн данни: AI допълва {n} места…", { n: gaps.length }));
  const results = await Promise.all(batches.map(async (batch, b) => {
    const offset = b ? batches[0].length : 0;
    const user = `${ctx}\n\nGaps:\n${batch.map((g, i) => gapLine(plan, g, i + offset)).join("\n")}\n\nFormat: ${schema}`;
    try { return (await ask(sys, user, onStatus))?.results || []; }
    catch (e) { plan.warnings.push(t("AI допълване на онлайн данните: {msg}", { msg: e.message })); return []; }
  }));
  let filled = 0;
  for (const r of results.flat()) {
    const g = gaps[+String(r?.id || "").replace(/\D/g, "")];
    if (!g || g.done) continue;
    try { const k = applyFill(plan, g, r); if (k) { g.done = true; filled += k; } }
    catch (e) { console.error(e); plan.warnings.push(t("AI допълване на онлайн данните: {msg}", { msg: e.message })); }
  }
  plan.aiFill.filled = filled;
  return filled;
}

// Каквото липсва и след AI + онлайн проверката → блок „Проверете ръчно“ с връзки (маршрути от онлайн данни).
export function markManual(plan) {
  plan.verify ||= { done: true, cityInfo: {}, sources: [], targets: [], others: [], ai: null, manual: [] };
  const manual = [];
  const old = THIS_YEAR - 3;
  const mark = (obj, need, why, ref) => {
    if (obj.verify && !obj.verify.manual) return;
    if (!need.length) { if (obj.verify?.manual) delete obj.verify; return; }
    obj.verify = { ...newVerify(need, why), state: "missing", missing: [...need], manual: true, contacts: { website: obj.url || "" } };
    manual.push({ obj, ...ref });
  };
  for (const d of plan.days) for (const it of d.items) {
    if (!["sight", "food"].includes(it.kind) || skipItem(it)) continue;
    const need = [], why = [];
    if (it.priceEur == null && !it.priceObj) { need.push("price"); why.push(t("няма цена")); }
    else if (it.priceYear && it.priceYear < old && !it.estimated) { need.push("price"); why.push(t("цената е от {y} г.", { y: it.priceYear })); }
    if (it.kind === "sight" && !it.hours) { need.push("hours"); why.push(t("няма надеждно работно време")); }
    mark(it, need, why, { type: "item", day: d, kind: it.kind, name: it.name || cleanTitle(it.title) });
  }
  for (const s of plan.stops || []) for (const h of s.stay || []) {
    const need = h.perPersonNight == null ? ["price"] : [];
    mark(h, need, need.length ? [t("няма цена")] : [], { type: "stay", stop: s, kind: "stay", name: h.name });
  }
  if (plan.form.transport !== "car") for (const tr of plan.transfers || []) {
    const holder = tr.scheduleCheck ||= {};
    const need = !tr.transit?.length && !tr.options?.length ? ["schedule"] : [];
    mark(holder, need, need.length ? [t("няма разписание")] : [], { type: "transfer", from: tr.from, to: tr.to, name: t("обществен транспорт"), tr });
  }
  plan.verify.manual = manual;
  return manual.length;
}

// ---------- изглед ----------
const tel = (n) => `<a href="tel:${esc(String(n).replace(/[^\d+]/g, ""))}">${esc(n)}</a>`;

function helpLinks(v, name, city, kind, plan) {
  const c = v.contacts || {};
  const what = v.missing.map((k) => ({ price: kind === "stay" ? "цени нощувка" : "цена билет", hours: "работно време", open: "отворено", schedule: "разписание" })[k]).filter(Boolean).map((x) => t(x)).join(" ");
  const L = [];
  if (c.website) L.push(ext(c.website, t("Официален сайт")));
  if (c.phone) c.phone.split(/;\s*/).slice(0, 2).forEach((p) => L.push(`☎ ${tel(p)}`));
  if (c.email) L.push(`✉ <a href="mailto:${esc(c.email)}">${esc(c.email)}</a>`);
  L.push(ext(gmapsSearch(`${name} ${city}`), t("Google Maps (часове, отзиви)")));
  L.push(ext(googleSearch(`"${name}" ${city} ${what} ${THIS_YEAR}`), t("Търсене в Google")));
  if (kind === "stay") L.push(ext(`https://www.booking.com/searchresults.html?ss=${enc(`${name} ${city}`)}`, "Booking.com"));
  L.push(ext(`https://www.tripadvisor.com/Search?q=${enc(`${name} ${city}`)}`, "Tripadvisor"));
  if (c.osm) L.push(ext(c.osm, "OpenStreetMap"));
  if (c.wv) L.push(ext(c.wv, "Wikivoyage"));
  const info = plan.verify?.cityInfo?.[city];
  const office = info?.offices?.[0];
  const officeHtml = office ? `<div>ℹ️ ${office.website ? ext(office.website, office.name) : ext(office.url, office.name)}${office.phone ? ` · ☎ ${tel(office.phone)}` : ""}${office.email ? ` · ✉ <a href="mailto:${esc(office.email)}">${esc(office.email)}</a>` : ""}${office.hours ? ` <small class="note">(${esc(bgText(office.hours))})</small>` : ""} — ${t("местният туристически информационен център може да потвърди.")}</div>`
    : `<div>ℹ️ ${ext(googleSearch(`${city} tourist information office`), t("Туристически информационен център – {city}", { city }))}</div>`;
  return `<div class="vf-help">${t("Проверете ръчно:")} ${L.join(" · ")}${c.address ? `<div>📍 ${esc(c.address)}</div>` : ""}${officeHtml}</div>`;
}

const srcList = (v) => v.sources.length ? ` <small class="note">${t("Източници:")} ${v.sources.map((s) => ext(s.url, s.label)).join(", ")}</small>` : "";

// Блок под всеки обект в програмата / картите за настаняване.
export function verifyHtml(obj, name, city, kind, plan) {
  const v = obj?.verify;
  if (!v || v.state === "pending") return "";
  const miss = v.missing.map(needLabel).join(", ");
  const fixed = v.fixed.length ? `<div>↻ <b>${t("Допълнено онлайн:")}</b> ${esc(v.fixed.join("; "))}${v.before ? ` <small class="note">(${t("AI посочи: {v}", { v: esc(v.before) })})</small>` : ""}</div>` : "";
  const allNotes = [...v.notes, ...v.doubts.map((d) => d.text)];
  const notes = allNotes.length ? `<ul>${allNotes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : "";
  if (v.state === "ok") return `<div class="vf vf-ok">✔ ${t("Проверено:")} ${esc(v.confirmed.join("; ") || t("данните са пълни"))}${srcList(v)}</div>`;
  if (v.state === "fixed") return `<div class="vf vf-fixed">${fixed}${v.confirmed.length ? `<div>✔ ${esc(v.confirmed.join("; "))}</div>` : ""}${srcList(v)}</div>`;
  if (v.state === "closed") {
    return `<div class="vf vf-closed">⛔ <b>${t("Вероятно не работи на датите на пътуването.")}</b>${notes}${srcList(v)}
      ${v.alternatives?.length ? `<div><b>${t("Алтернативи наблизо (Wikivoyage):")}</b> ${v.alternatives.map((a) => `${ext(a.url, a.name)}${a.price ? ` <small>(${esc(bgText(a.price))})</small>` : ""}${a.phone ? ` ☎ ${tel(a.phone)}` : ""}`).join(" · ")}</div>` : ""}
      ${helpLinks({ ...v, missing: ["open"] }, name, city, kind, plan)}</div>`;
  }
  const keptAI = v.missing.includes("price") && (obj.fromAI || plan.source === "ai") && (obj.priceEur != null || obj.perPersonNight != null || obj.price_eur != null) ? ` ${t("Показаната цена е от AI и не е потвърдена.")}` : "";
  return `<div class="vf vf-miss">⚠ <b>${t("Липсва надеждна информация")}</b>${miss ? ` ${t("за: {what}", { what: esc(miss) })}` : ""}.${keptAI}${notes}${fixed}${v.confirmed.length ? `<div>✔ ${esc(v.confirmed.join("; "))}</div>` : ""}${srcList(v)}
    ${helpLinks(v, name, city, kind, plan)}</div>`;
}

// Кратък маркер за цена в таблиците с полети/транспорт.
export function priceCell(o, code, links) {
  if (o.price_eur != null) return `${money(o.price_eur, code)}${o.priceSource ? `<br><small class="note">${esc(o.priceSource)}</small>` : ""}`;
  if (!o.verify) return "—";
  return `<span class="vf-tag">${t("Липсва надеждна информация")}</span>${links?.length ? `<br><small>${links.slice(0, 2).map((l) => ext(l.url, l.label)).join(" · ")}</small>` : ""}`;
}

export function verifySummary(plan) {
  const vr = plan.verify;
  if (!vr) return "";
  const seen = new Set(), list = [];
  for (const r of [...allRefs(plan), ...(vr.manual || [])]) if (r.obj.verify && !seen.has(r.obj)) { seen.add(r.obj); list.push(r); }
  const cnt = { ok: 0, fixed: 0, missing: 0, conflict: 0, closed: 0 };
  list.forEach((r) => cnt[r.obj.verify.state] = (cnt[r.obj.verify.state] || 0) + 1);
  const label = (r) => {
    if (r.type === "flight") return t("Полет {from} → {to} ({name})", { from: r.from || "", to: r.to || "", name: r.name || "" });
    if (r.type === "transfer") return `${r.from} → ${r.to} (${r.name})`;
    const n = r.t?.names?.[0] || r.name || r.obj.title;
    return `${r.day ? `${t("Ден {n}", { n: r.day.n })} · ` : ""}${n}${r.type === "stay" ? ` (${t("настаняване")})` : ""}`;
  };
  const issues = list.filter((r) => ["missing", "conflict", "closed"].includes(r.obj.verify.state));
  const ICON = { missing: "⚠", conflict: "⚠", closed: "⛔" };
  const goto = (r) => r.type === "stay" ? "stays" : r.type === "flight" ? "flights" : r.type === "transfer" ? "transport" : "program";
  const live = plan.source === "live";
  const checked = list.length - (vr.manual?.length || 0);
  return `<div class="vf-sum">
    <h3>${live ? t("🔎 Проверка на данните") : t("🔎 Проверка на данните от AI")}</h3>
    ${plan.aiFill?.gaps ? `<p>${t("Онлайн данните бяха непълни на {gaps} места — AI ги допълни на {filled}; данните от AI са проверени в отворени източници.", { gaps: plan.aiFill.gaps, filled: plan.aiFill.filled })}</p>` : ""}
    ${checked > 0 ? `<p>${t("Проверени са {n} позиции", { n: checked })}${vr.sources.length ? ` ${t("в {src}", { src: esc(vr.sources.join(", ")) })}` : ""}${vr.ai ? ` ${t("+ целева AI заявка с уеб търсене ({checked} пропуска, {fixed} попълнени)", { checked: vr.ai.checked, fixed: vr.ai.fixed })}` : ""}.</p>` : ""}
    <p><span class="vf-count vf-ok">✔ ${t("потвърдени: {n}", { n: cnt.ok })}</span> <span class="vf-count vf-fixed">↻ ${t("допълнени: {n}", { n: cnt.fixed })}</span>
    <span class="vf-count vf-miss">⚠ ${t("липсва надеждна информация: {n}", { n: cnt.missing + cnt.conflict })}</span> <span class="vf-count vf-closed">⛔ ${t("вероятно затворени: {n}", { n: cnt.closed })}</span></p>
    ${vr.aiRunning ? `<p class="note">⏳ ${t("Целева AI проверка на {n} оставащи пропуска… Резултатите ще се появят автоматично.", { n: vr.aiRunning })}</p>` : ""}
    ${issues.length ? `<details><summary>${t("Какво трябва да проверите ръчно ({n})", { n: issues.length })}</summary><ul>${issues.map((r) => {
      const v = r.obj.verify;
      return `<li>${ICON[v.state]} <button type="button" class="btn-link" data-goto="${goto(r)}">${esc(label(r))}</button> — ${esc(v.state === "closed" ? t("вероятно затворено") : [v.missing.map(needLabel).join(", "), ...v.notes, ...v.doubts.map((d) => d.text)].filter(Boolean).join("; "))}${r.type === "transfer" && r.tr?.localLinks?.length ? ` · ${[...(r.tr.localLinks || []), ...(r.tr.transitLinks || [])].slice(0, 3).map((l) => ext(l.url, l.label)).join(" · ")}` : ""}</li>`;
    }).join("")}</ul></details>` : ""}
    <p class="note">${t("Липсващите данни се търсят само за конкретните обекти; заменят се само когато източникът е надежден и поне толкова актуален. Цените в Wikivoyage са с годината на последната редакция и са преизчислени с инфлацията.")}</p>
  </div>`;
}
