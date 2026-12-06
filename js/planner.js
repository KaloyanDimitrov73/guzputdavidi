import { countryName, parseDate, addDays, isoDate, haversineKm, parsePrice, toEUR, politeNominatim, enc, CURR, priceNow } from "./util.js?v=2026-12-11";
import * as L from "./live.js?v=2026-12-11";
import { t as T, LANG } from "./i18n.js?v=2026-12-11";   // „t“ е заето (час в програмата)
import { wvPage, parseListings, parseCities, parseDistricts, parseItineraries, wvUrl, closedDays, sightKind, stayKind, discountHints } from "./wikivoyage.js?v=2026-12-11";
import { flightSearchLinks, connectionLinks, estFlightPrice, FALLBACK_AIRLINES, stayLinks, placeLinks, directionsUrl, carRentalLinks, transitLinks, tourLinks, foodLinks, itineraryRefs, localTransportLinks, travellerReports } from "./links.js?v=2026-12-11";

const enName = new Intl.DisplayNames(["en"], { type: "region" });
const SIGHT_HOURS = { museum: 2, castle: 2, religious: 1, history: 1.5, nature: 2, view: 1, beach: 3, market: 1.5, entertainment: 2, other: 1.5 };
const MEAL_EST = { budget: 12, mid: 25, lux: 60 };
// Price tiers (EUR per person): stays per night, meals, sight tickets.
const TIERS = ["budget", "mid", "lux"];
const TIER_LIMITS = { stay: [40, 100], food: [12, 35], sight: [8, 25] };
export function priceTier(eur, kind) {
  if (eur == null) return null;
  const [a, b] = TIER_LIMITS[kind];
  return eur < a ? "budget" : eur <= b ? "mid" : "lux";
}
// 0 = matches the chosen class, 1 = neighbouring class, 2 = opposite; unknown in between.
const tierDist = (tier, want) => (tier ? Math.abs(TIERS.indexOf(tier) - TIERS.indexOf(want)) : 0.9);
const LOCAL_LANG = { CN: "zh", TW: "zh", HK: "zh", JP: "ja", KR: "ko", RU: "ru", UA: "uk", BY: "be", TH: "th", GR: "el", IL: "he", EG: "ar", SA: "ar", AE: "ar", MA: "ar", IR: "fa", VN: "vi", GE: "ka", AM: "hy" };
const DIET_RE = { vegetarian: /vegetarian|veggie/i, vegan: /vegan/i, halal: /halal/i, kosher: /kosher/i, gluten_free: /gluten/i };

function allocate(total, weights, min = 2) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const out = weights.map((w) => Math.max(min, Math.floor((total * w) / sum)));
  let diff = total - out.reduce((a, b) => a + b, 0);
  for (let i = 0, guard = 0; diff !== 0 && guard < 1000; i = (i + 1) % out.length, guard++) {
    if (diff > 0) { out[i]++; diff--; } else if (out[i] > min) { out[i]--; diff++; }
  }
  return out;
}

function nearestOrder(points, start) {
  const rest = [...points], out = [];
  let cur = start;
  while (rest.length) {
    rest.sort((a, b) => (cur && a.lat != null ? haversineKm(cur, a) : 0) - (cur && b.lat != null ? haversineKm(cur, b) : 0));
    cur = rest.shift();
    out.push(cur);
  }
  return out;
}

// Средна актуална цена на горивото за държавите (вж. live.js).
export const fuelFor = L.fuelFor;

async function safe(p, fallback, warnings, label) {
  try { return await p; } catch (e) { warnings.push(`${label}: ${e.message}`); return fallback; }
}

async function geocodeEn(name, cc) {
  const d = await politeNominatim(`https://nominatim.openstreetmap.org/search?q=${enc(name)}&format=json&limit=1&namedetails=1&countrycodes=${cc.toLowerCase()}&accept-language=${LANG}`);
  if (!d[0]) return null;
  return { name: d[0].name, page: d[0].namedetails?.["name:en"] || d[0].namedetails?.name || name, local: d[0].namedetails?.name || "", lat: +d[0].lat, lon: +d[0].lon, wikidata: "" };
}

export async function buildLivePlan(f, progress) {
  const warnings = [];
  const n = f.travellers.length;
  const adults = f.travellers.filter((t) => t.age >= 16).length || 1;
  const childAges = f.travellers.filter((t) => t.age < 16).map((t) => t.age);
  const plan = { source: "live", generated: new Date().toISOString(), form: f, countries: [], stops: [], flights: [], transfers: [], days: [], stays: [], food: [], sights: [], refs: [], warnings };

  progress(T("Валутни курсове…"));
  await safe(L.loadFX(), null, warnings, T("Валутни курсове"));

  progress(T("Търсене на началната точка…"));
  const originPt = await safe(L.geocode(f.origin), null, warnings, T("Начална точка"));
  CURR.homeCode = originPt?.cc || f.passport;
  const homeInfo = await safe(L.countryInfo(CURR.homeCode), {}, warnings, T("Валута на държавата ви"));
  CURR.home = homeInfo.currencies?.[0] || "EUR";
  CURR.byCountry = {};
  const fuelP = f.transport !== "public" ? L.fuelPricesFor([...new Set([...f.dests.map((d) => d.code), CURR.homeCode].filter(Boolean))], f.car?.fuelType) : Promise.resolve({});
  await safe(L.loadInflation([...new Set(f.dests.map((d) => d.code))]), null, warnings, T("Инфлация (Световна банка)"));

  // ---- countries & cities ----
  const stopsPerCountry = [];
  for (const d of f.dests) {
    const cname = countryName(d.code), cen = enName.of(d.code);
    progress(T("{country}: визи, основна информация, градове…", { country: cname }));
    const [info, visa, wvCountry, hol] = await Promise.all([
      safe(L.countryInfo(d.code), {}, warnings, `${cname} – Wikidata`),
      safe(L.visaFor(f.passport, d.code), { status: T("Неуспешно зареждане на визовите данни."), level: "warn", notes: [] }, warnings, T("{country} – визи", { country: cname })),
      safe(wvPage(cen), null, warnings, `${cname} – Wikivoyage`),
      safe(L.holidays(d.code, [...new Set([f.start.slice(0, 4), f.end.slice(0, 4)])]), [], warnings, T("{country} – празници", { country: cname }))
    ]);
    const holidays = hol.filter((h) => h.date >= f.start && h.date <= f.end);
    CURR.byCountry[d.code] = info.currencies?.[0] || "EUR";
    const [airlines, emb] = await Promise.all([
      safe(L.nationalAirlines(info.qid), [], warnings, T("{country} – национални авиокомпании", { country: cname })),
      safe(L.embassy(f.passport, d.code), null, warnings, T("{country} – посолство", { country: cname }))
    ]);
    let cities = [];
    if (d.cities.length) {
      for (const c of d.cities) {
        const g = await safe(geocodeEn(c, d.code), null, warnings, T("Град „{city}“", { city: c }));
        if (g) cities.push(g);
      }
    }
    if (!cities.length && wvCountry) {
      cities = parseCities(wvCountry.text);
      const qs = cities.map((c) => c.wikidata).filter(Boolean);
      const [pop, labels] = await Promise.all([
        safe(L.cityPopularity(qs), {}, warnings, T("Популярност на градовете")),
        safe(L.cityLabels(qs, LOCAL_LANG[d.code]), {}, warnings, T("Имена на градовете"))
      ]);
      cities.sort((a, b) => (pop[b.wikidata] || 0) - (pop[a.wikidata] || 0));
      cities.forEach((c) => { const l = labels[c.wikidata]; if (l?.name) c.name = l.name; if (l?.local) c.local = l.local; });
    }
    if (!cities.length && info.capital) {
      const g = await safe(geocodeEn(info.capital, d.code), null, warnings, T("Столица"));
      if (g) cities.push(g);
    }
    plan.countries.push({ code: d.code, name: cname, en: cen, info, visa, holidays, airlines, embassy: emb, itineraries: wvCountry ? parseItineraries(wvCountry.text) : [] });
    stopsPerCountry.push({ code: d.code, cities });
  }

  const totalDays = f.nights + 1;
  const perCountry = allocate(totalDays, stopsPerCountry.map((c) => Math.min(3, Math.max(1, c.cities.length))));
  let prevPt = originPt;
  stopsPerCountry.forEach((c, i) => {
    const days = perCountry[i];
    const want = Math.max(1, Math.min(c.cities.length, Math.floor(days / (f.pace === "packed" ? 2 : 3)) || 1));
    let chosen = c.cities.slice(0, want);
    if (!chosen.length) chosen = [{ name: countryName(c.code), page: enName.of(c.code), lat: null, lon: null }];
    chosen = nearestOrder(chosen, prevPt);
    allocate(days, chosen.map(() => 1), 1).forEach((dd, j) => plan.stops.push({ code: c.code, city: chosen[j], days: dd }));
    prevPt = chosen[chosen.length - 1];
  });

  // ---- per-city live data ----
  let dayCursor = parseDate(f.start);
  for (const stop of plan.stops) {
    const city = stop.city;
    progress(T("{city}: забележителности, храна, настаняване…", { city: city.name }));
    stop.from = isoDate(dayCursor);
    dayCursor = addDays(dayCursor, stop.days);
    stop.to = isoDate(addDays(dayCursor, -1));
    let listings = [];
    const early = city.lat != null;
    const poisP = early ? safe(L.cityPOIs(city.lat, city.lon), { food: [], shops: [], stays: [] }, warnings, `${city.name} – OpenStreetMap`) : null;
    const weatherP = early ? safe(L.weather(city.lat, city.lon, stop.from, stop.to), null, warnings, T("{city} – времето", { city: city.name })) : null;
    const page = await safe(wvPage(city.page), null, warnings, `${city.name} – Wikivoyage`);
    if (page) {
      stop.wvTitle = page.title;
      listings = parseListings(page.text, page.title);
      const districts = parseDistricts(page.text, page.title).slice(0, 8);
      for (let k = 0; k < districts.length; k += 3) {   // small batches: Wikivoyage rate-limits bursts
        const dps = await Promise.all(districts.slice(k, k + 3).map((dist) => safe(wvPage(dist), null, warnings, dist)));
        for (const dp of dps) if (dp) listings.push(...parseListings(dp.text, dp.title));
      }
    }
    if (city.lat == null) {
      const withPos = listings.filter((l) => l.lat != null);
      if (withPos.length) { city.lat = withPos.reduce((a, l) => a + l.lat, 0) / withPos.length; city.lon = withPos.reduce((a, l) => a + l.lon, 0) / withPos.length; }
      else Object.assign(city, await safe(L.geocode(city.page, stop.code), {}, warnings, city.name) || {});
    }
    const cur = plan.countries.find((c) => c.code === stop.code)?.info?.currencies?.[0];
    const priced = (l) => { const priceObj = parsePrice(l.price, cur); return { priceObj, now: priceObj ? priceNow(priceObj, l.priceYear, stop.code) : null }; };
    stop.sights = listings.filter((l) => ["see", "do"].includes(l.type) && l.lat != null)
      .map((l) => ({ ...l, kind: sightKind(l), ...priced(l), closed: [...closedDays(l.hours)], discount: discountHints(l.price), city: city.name, code: stop.code }));
    const qids = [...new Set(stop.sights.map((s) => s.wikidata).filter((q) => /^Q\d+$/.test(q)))].slice(0, 200);
    const facts = await safe(L.sightFacts(qids), {}, warnings, T("{city} – Wikidata (официални сайтове)", { city: city.name }));
    stop.sights.forEach((s) => {
      const x = facts[s.wikidata] || {};
      s.popularity = x.links || 0;
      s.official = x.site || s.url || "";
      if (!s.image && x.image) s.image = x.image;
    });
    stop.eat = listings.filter((l) => ["eat", "drink"].includes(l.type) && l.lat != null).map((l) => ({ ...l, ...priced(l), city: city.name, code: stop.code }));
    stop.sleep = listings.filter((l) => l.type === "sleep").map((l) => ({ ...l, kind: stayKind(l), ...priced(l), city: city.name, code: stop.code }));
    const empty = { food: [], shops: [], stays: [] };
    stop.osm = await (poisP || (city.lat != null ? safe(L.cityPOIs(city.lat, city.lon), empty, warnings, `${city.name} – OpenStreetMap`) : empty));
    stop.weather = await (weatherP || (city.lat != null ? safe(L.weather(city.lat, city.lon, stop.from, stop.to), null, warnings, T("{city} – времето", { city: city.name })) : null));
    stop.currency = cur;
  }

  plan.fuel = await safe(fuelP, {}, warnings, T("Цени на горивата"));

  // ---- flights ----
  const needFlight = (a, b) => a && b && a.lat != null && b.lat != null && haversineKm(a, b) > 450;
  const first = plan.stops[0], last = plan.stops[plan.stops.length - 1];
  const flightLegs = [];
  if (needFlight(originPt, first.city)) flightLegs.push({ dir: "out", from: originPt, fromLabel: f.origin, to: first.city, toCode: first.code, date: f.start, stopIdx: 0 });
  plan.stops.forEach((s, i) => {
    if (i && s.code !== plan.stops[i - 1].code && haversineKm(plan.stops[i - 1].city, s.city) > 700)
      flightLegs.push({ dir: "between", from: plan.stops[i - 1].city, fromLabel: plan.stops[i - 1].city.name, to: s.city, toCode: s.code, date: s.from, stopIdx: i });
  });
  if (needFlight(last.city, originPt)) flightLegs.push({ dir: "back", from: last.city, fromLabel: last.city.name, to: originPt, toLabel: f.origin, date: f.end, stopIdx: plan.stops.length - 1 });

  for (const leg of flightLegs) {
    progress(T("Полети {from} → {to}…", { from: leg.fromLabel, to: leg.to.name || leg.toLabel }));
    const [fromA, toA] = await Promise.all([
      safe(L.airportsNear(leg.from.lat, leg.from.lon), [], warnings, T("Летища")),
      safe(L.airportsNear(leg.to.lat, leg.to.lon), [], warnings, T("Летища"))
    ]);
    let airlines = [];
    for (const a of fromA.slice(0, 2)) {
      airlines = await safe(L.airlinesOnRoute(a, toA, leg.to.page || leg.to.name), [], warnings, T("Авиокомпании"));
      if (airlines.length) { leg.viaAirport = a; break; }
    }
    leg.routeAware = airlines.length > 0;
    const tierSort = (a) => (f.budget === "budget" ? (a.lowCost ? 0 : 1) : f.budget === "lux" ? (a.lowCost ? 1 : 0) : 0);
    leg.fromAirports = fromA.slice(0, 3);
    leg.toAirports = toA.slice(0, 3);
    const fa = leg.viaAirport || fromA[0], ta = toA[0];
    const [offFrom, offTo] = await Promise.all([safe(L.utcOffset(leg.from), null, warnings, T("Часова зона")), safe(L.utcOffset(leg.to), null, warnings, T("Часова зона"))]);
    leg.tzShift = offFrom != null && offTo != null ? Math.round((offTo - offFrom) / 60) : 0;
    leg.dep = leg.dir === "back" ? 16 * 60 : 8 * 60;
    leg.code = leg.toCode || plan.stops[leg.stopIdx]?.code;
    const fromCode = fa?.iata || leg.fromLabel, toCode = ta?.iata || leg.to.name;
    leg.links = flightSearchLinks({ from: fromCode, to: toCode, date: leg.date, ret: f.end, adults, childAges, budget: f.budget, flex: f.flex, oneWay: true });
    if (leg.dir === "out" && flightLegs.at(-1)?.dir === "back") {
      leg.returnLinks = flightSearchLinks({ from: fromCode, to: toCode, date: f.start, ret: f.end, adults, childAges, budget: f.budget, flex: f.flex, oneWay: false });
    }
    // No direct flight found → itineraries with a transfer at a hub (e.g. Sofia → Istanbul → Beijing), both directions.
    if (!airlines.length && fromA[0] && ta) {
      progress(T("Полети с прекачване {from} → {to}…", { from: leg.fromLabel, to: leg.to.name || leg.toLabel }));
      const conns = await safe(L.connections(fromA[0], toA.slice(0, 3), leg.to.page || leg.to.name), [], warnings, T("Полети с прекачване"));
      leg.connections = [];
      for (const c of conns) {
        const offHub = await safe(L.utcOffset(c.hub), null, warnings, T("Часова зона"));
        const tz1 = offFrom != null && offHub != null ? Math.round((offHub - offFrom) / 60) : 0;
        const tz2 = offHub != null && offTo != null ? Math.round((offTo - offHub) / 60) : 0;
        const km1 = haversineKm(fromA[0], c.hub), km2 = haversineKm(c.hub, ta);
        const min1 = Math.round(km1 / 780 * 60 + 40), min2 = Math.round(km2 / 780 * 60 + 40);
        const lay = f.budget === "lux" ? 90 : 150;
        const arr1 = leg.dep + min1 + tz1, dep2 = arr1 + lay, arr2 = dep2 + min2 + tz2;
        const dayOf = (m) => isoDate(addDays(parseDate(leg.date), Math.floor(m / 1440)));
        const sort = (list) => [...list].sort((a, b) => tierSort(a) - tierSort(b)).slice(0, 5);
        const segs = [
          { from: fromA[0].iata, fromName: fromA[0].name, to: c.hub.iata, toName: c.hub.name, date: leg.date, dep: leg.dep, arr: arr1, arrDate: dayOf(arr1), min: min1, km: Math.round(km1), airlines: sort(c.leg1) },
          { from: c.hub.iata, fromName: c.hub.name, to: ta.iata, toName: ta.name, date: dayOf(dep2), dep: dep2, arr: arr2, arrDate: dayOf(arr2), min: min2, km: Math.round(km2), airlines: sort(c.leg2) }
        ];
        leg.connections.push({ hub: c.hub, segs, layover: lay, arr: arr2, minutes: min1 + lay + min2, km: Math.round(km1 + km2),
          priceEst: Math.round(estFlightPrice(km1 + km2, f.budget) * 0.92),
          links: connectionLinks(segs.map((x) => ({ from: x.from, to: x.to, date: x.date })), adults, childAges, f.budget) });
      }
      // budget → cheapest estimate first; otherwise shortest travel time first
      leg.connections.sort((a, b) => f.budget === "budget" ? a.priceEst - b.priceEst : a.minutes - b.minutes);
    }
    if (!airlines.length) airlines = FALLBACK_AIRLINES;
    leg.airlines = [...airlines].sort((a, b) => tierSort(a) - tierSort(b)).slice(0, 8);
    const best = leg.connections?.[0];
    if (best) {
      leg.km = best.km; leg.estMinutes = best.minutes; leg.arr = best.arr; leg.via = best.hub; leg.priceEst = best.priceEst;
    } else {
      const km = fa && ta ? haversineKm(fa, ta) : haversineKm(leg.from, leg.to);
      leg.km = Math.round(km);
      leg.estMinutes = Math.round(km / 780 * 60 + 40);
      leg.arr = leg.dep + leg.estMinutes + leg.tzShift;   // local time at arrival (may be ≥ 24:00 → next day)
      leg.priceEst = estFlightPrice(km, f.budget);
    }
    plan.flights.push(leg);
  }
  plan.ageWarnings = ageWarnings(f.travellers);

  // ---- ground transfers between stops ----
  for (let i = 1; i < plan.stops.length; i++) {
    const a = plan.stops[i - 1], b = plan.stops[i];
    if (plan.flights.some((fl) => fl.dir === "between" && fl.stopIdx === i)) continue;
    progress(T("Транспорт {from} → {to}…", { from: a.city.name, to: b.city.name }));
    plan.transfers.push(await buildTransfer(a.city, b.city, b.from, f, warnings, b.code, plan.fuel, a.code));
  }
  const arrive = plan.flights.find((x) => x.dir === "out");
  plan.carLinks = carRentalLinks({ city: plan.stops[0].city.page || plan.stops[0].city.name, country: enName.of(plan.stops[0].code), iata: arrive?.toAirports?.[0]?.iata || "",
    from: arrive?.date || f.start, to: f.end, code: plan.stops[0].code, cityBg: plan.stops[0].city.name, countryBg: countryName(plan.stops[0].code) });

  // ---- stays ----
  for (const stop of plan.stops) {
    stop.nights = stop === last ? stop.days - 1 : stop.days;
    if (stop.nights <= 0) continue;
    stop.stay = chooseStays(stop, f, n, adults);
    stop.stayLinks = stayLinks(stop.city.page || stop.city.name, stop.from, isoDate(addDays(parseDate(stop.from), stop.nights)), adults, childAges, f.stayTypes, stop.code, f.budget);
  }

  // ---- schedule ----
  progress(T("Съставяне на програмата по дни…"));
  buildDays(plan, f);

  // ---- references ----
  for (const c of plan.countries) {
    c.refs = [
      ...c.itineraries.slice(0, 6).map((x) => ({ label: T("Wikivoyage маршрут: {title}", { title: x }), url: wvUrl(x) })),
      ...itineraryRefs(c.en, c.name, totalDays, f.start)
    ];
    c.reports = travellerReports(c.code, c.en, c.name, totalDays, f.start);
    c.quality = assessQuality(plan, c, f);
  }
  plan.tours = plan.stops.map((s) => ({ city: s.city.name, links: tourLinks(s.city.page || s.city.name, s.from, s.to, f.tour, s.code, f.budget, enName.of(s.code), adults, s.city.name) }));
  plan.foodLinks = plan.stops.map((s) => ({ city: s.city.name, links: foodLinks(s.city.page || s.city.name, f.food.prefs, s.code, f.budget, s.city.local) }));
  plan.foodPicks = plan.stops.map((s) => ({ city: s.city.name, code: s.code, list: rankFood(s, f) }));
  plan.poiSources = [...new Set(plan.stops.map((s) => s.osm?.source).filter(Boolean))];
  return plan;
}

// How complete is the non-AI plan for a country? Returns {ok, score, missing[]} (missing: labels in the site language).
function assessQuality(plan, c, f) {
  const stops = plan.stops.filter((s) => s.code === c.code);
  const days = plan.days.filter((d) => d.code === c.code);
  const perDay = { relaxed: 2, balanced: 3, packed: 4 }[f.pace];
  const missing = [];
  let weight = 0;
  const miss = (label, w = 1) => { missing.push(label); weight += w; };
  const sights = stops.reduce((a, s) => a + (s.sights?.length || 0), 0);
  if (sights < days.length * perDay) miss(T("забележителности с координати"), 2);
  const items = days.flatMap((d) => d.items.filter((i) => ["sight", "food", "stay"].includes(i.kind)));
  const realPrices = items.filter((i) => i.priceObj || (i.kind === "stay" && i.priceEur != null)).length;
  if (!items.length || realPrices / items.length < 0.3) miss(T("цени"));
  const old = items.filter((i) => i.priceYear && i.priceYear < new Date().getFullYear() - 3).length;
  if (realPrices && old / realPrices > 0.5) miss(T("актуални цени (повечето са на над 3 години)"));
  if (days.flatMap((d) => d.items).filter((i) => i.free).length > days.length) miss(T("ресторанти и програма за целия ден"));
  if (stops.some((s) => s.nights > 0 && !s.stay?.length)) miss(T("места за настаняване"), 2);
  else if (stops.some((s) => s.nights > 0 && s.stay?.[0]?.perPersonNight == null)) miss(T("цени на настаняването"));
  const tr = plan.transfers.filter((t) => t.code === c.code);
  if (f.transport !== "car" && tr.some((t) => !t.transit?.length)) miss(T("разписания и цени на обществения транспорт"), 2);
  return { ok: weight < 2, score: Math.max(0, 100 - weight * 20), missing };
}

function ageWarnings(travellers) {
  const w = [];
  if (travellers.some((t) => t.age == null || isNaN(t.age))) w.push(T("Моля, въведете възрастта на всеки пътник — авиокомпаниите имат възрастови ограничения и различни тарифи."));
  if (travellers.some((t) => t.age < 2)) w.push(T("Бебе под 2 г.: пътува в скута на възрастен (16+/18+ според авиокомпанията), обикновено срещу такса; по едно бебе на възрастен."));
  if (travellers.some((t) => t.age >= 2 && t.age < 12)) w.push(T("Деца 2–11 г.: детска тарифа при традиционните авиокомпании; при нискотарифните — обикновено пълна цена, но задължително място до придружител."));
  if (travellers.every((t) => t.age < 16)) w.push(T("Всички пътници са под 16 г.: нискотарифните авиокомпании (Ryanair, Wizz Air, easyJet) НЕ превозват непридружени деца под 16 г. Традиционните предлагат платена услуга „непридружено дете“ (обикновено 5–15 г.)."));
  else if (travellers.some((t) => t.age < 16) && !travellers.some((t) => t.age >= 16)) w.push(T("Нужен е придружител на поне 16 г."));
  if (travellers.some((t) => t.disabled)) w.push(T("Пътник с увреждане: заявете безплатна асистенция (PRM) в авиокомпанията поне 48 ч преди полета; придвижващите помощни средства се превозват безплатно."));
  if (travellers.some((t) => t.refugee)) w.push(T("Бежанци/лица с международна закрила: проверете дали документът ви за пътуване се приема от авиокомпанията и от държавите по маршрута (вкл. транзитните) — нужна може да е виза."));
  if (travellers.some((t) => t.age >= 12 && t.age < 18)) w.push(T("Пътници 12–17 г.: при пътуване без родител някои държави изискват нотариално заверено родителско съгласие."));
  return w;
}

async function buildTransfer(a, b, date, f, warnings, code, fuel = {}, fromCode = code) {
  const t = { from: a.name, to: b.name, fromPt: a, toPt: b, date, code, km: Math.round(haversineKm(a, b)) };
  if (f.transport !== "car") {
    t.transit = await safe(L.transit(a, b, date, 9), [], warnings, T("Обществен транспорт {from}–{to}", { from: a.name, to: b.name }));
    t.localLinks = localTransportLinks(code, a, b, date);
    t.transitLinks = transitLinks(a.page || a.name, b.page || b.name, date, code, f.budget);
    t.transit = sortTransit(t.transit, f.budget);
  }
  if (f.transport !== "public") {
    const r = await safe(L.drive(a, b), null, warnings, T("Маршрут с кола {from}–{to}", { from: a.name, to: b.name }));
    if (r) {
      const type = f.car.fuelType || "petrol", spec = L.fuelSpec(type);
      const cons = f.car.cons ?? spec.cons, tank = f.car.tank ?? spec.tank;
      const actual = L.fuelFor(fuel, [fromCode, code], type);
      const price = f.car.fuel ?? actual?.price ?? spec.fallback;
      const litres = r.km * cons / 100;
      const rangeKm = tank / cons * 100 * 0.8;
      const stopCount = Math.floor(r.km / rangeKm);
      const pts = [];
      for (let s = 1; s <= stopCount; s++) pts.push(r.coords[Math.floor((r.coords.length - 1) * (s * rangeKm) / r.km)]);
      const fw = await safe(L.fuelAndWash(pts.length ? pts : [r.coords[Math.floor(r.coords.length / 2)]], b, type), { fuel: [], washes: [] }, warnings, T("Бензиностанции"));
      const live = await safe(L.fuelPrices(code, b), null, warnings, T("Цени на горивата"));
      const perFill = Math.min(tank, litres) * price;
      t.car = { km: Math.round(r.km), sec: r.sec, litres: +litres.toFixed(1), cost: +(litres * price).toFixed(2), perFill: +perFill.toFixed(2), fills: Math.max(1, stopCount), fuel: fw.fuel, washes: fw.washes, fuelSource: fw.source, livePrices: live, coords: r.coords,
        cons, tank, consDefault: f.car.cons == null, tankDefault: f.car.tank == null,
        fuelPrice: +price.toFixed(3), fuelAuto: f.car.fuel == null && !!actual, fuelDerived: f.car.fuel == null && !!actual?.derived, fuelEstimated: f.car.fuel == null && !actual, fuelType: type,
        fuelInfo: actual ? actual.info : [] };
    }
  }
  return t;
}

// budget → cheapest modes (bus/regional) first; lux → fastest/fewest changes; mid → balanced.
const MODE_COST = { COACH: 0, BUS: 0, REGIONAL_RAIL: 1, SUBURBAN: 1, RAIL: 1, REGIONAL_FAST_RAIL: 2, LONG_DISTANCE: 2, NIGHT_RAIL: 2, HIGHSPEED_RAIL: 3, AIRPLANE: 4 };
function sortTransit(list, budget) {
  if (!Array.isArray(list) || list.length < 2) return list;
  const cost = (o) => Math.max(0, ...o.legs.map((l) => MODE_COST[l.mode] ?? 1));
  const sorted = [...list].sort((a, b) => budget === "budget" ? cost(a) - cost(b) || a.duration - b.duration
    : budget === "lux" ? a.duration - b.duration || a.transfers - b.transfers
    : a.transfers - b.transfers || a.duration - b.duration);
  sorted.sampleDate = list.sampleDate;
  return sorted;
}

// Стойности по подразбиране, ако полетата на калкулатора за гориво са празни (цена: ако няма актуални данни).
export const DEFAULT_CAR = { cons: L.FUEL_TYPES.petrol.cons, tank: L.FUEL_TYPES.petrol.tank, fuel: L.FUEL_TYPES.petrol.fallback };

const foodTier = (e) => e.tier || priceTier(e.now?.eurToday, "food") || (e.kind === "fast_food" ? "budget" : null);
// Restaurants of a city, the chosen price class first (for the "Храна" tab).
function rankFood(stop, f) {
  const list = [...stop.eat.filter((e) => e.type === "eat"), ...(stop.osm?.food || []).filter((o) => o.kind !== "cafe")]
    .map((e) => ({ name: e.name, tier: foodTier(e), cuisine: e.cuisine || "", price: e.price || "", priceEur: e.now?.eurToday ?? null, priceObj: e.priceObj || null, priceYear: e.priceYear || null,
      url: e.url || "", lat: e.lat, lon: e.lon, desc: e.content || "", source: e.source }))
    .filter((e) => e.name);
  const seen = new Set();
  return list.filter((e) => !seen.has(e.name) && seen.add(e.name))
    .sort((a, b) => tierDist(a.tier, f.budget) - tierDist(b.tier, f.budget) || (b.source === "wikivoyage") - (a.source === "wikivoyage"))
    .slice(0, 12);
}

function stayTier(s) {
  if (s.tier) return s.tier;
  const st = parseFloat(s.stars);
  if (s.kind === "hostel") return "budget";
  if (st) return st <= 2 ? "budget" : st >= 4 ? "lux" : "mid";
  return null;
}

function chooseStays(stop, f, n, adults) {
  const types = f.stayTypes.length ? f.stayTypes : ["hotel"];
  const perPersonOf = (s) => {
    const perNightRoom = s.now ? s.now.eurToday : null;
    const perPerson = /dorm|per person|pp\b|bed/i.test(s.price || "") || s.kind === "hostel";
    const rooms = perPerson ? n : Math.max(1, Math.ceil(adults / 2));
    return perNightRoom == null ? null : (perPerson ? perNightRoom : perNightRoom * rooms / n);
  };
  const pool = [...stop.sleep, ...stop.osm.stays.map((s) => ({ ...s, type: "sleep" }))]
    .filter((s) => types.includes(s.kind))
    .map((s) => {
      const perPersonNight = perPersonOf(s);
      const tier = stayTier(s) || priceTier(perPersonNight, "stay");
      let score = (s.priceObj ? 2 : 0) + (s.amenities?.length ? 1 : 0) + (s.lat != null && stop.city.lat != null ? 1 - Math.min(3, haversineKm(stop.city, s) / 1.5) : 0);
      if (f.budget === "lux" && /luxury|5-star|spa|resort/i.test(s.content || "")) score += 2;
      if (f.budget === "budget" && /cheap|budget|hostel|dorm/i.test(s.content || "")) score += 1;
      return { ...s, tier, score, perPersonNight, dist: tierDist(tier, f.budget) };
    })
    // 1) the chosen price class first, 2) within it: cheapest (budget) / most expensive (lux) / best score (mid)
    .sort((a, b) => a.dist - b.dist
      || (f.budget === "budget" && a.perPersonNight != null && b.perPersonNight != null ? a.perPersonNight - b.perPersonNight : 0)
      || (f.budget === "lux" && a.perPersonNight != null && b.perPersonNight != null ? b.perPersonNight - a.perPersonNight : 0)
      || b.score - a.score);
  return pool.slice(0, 5).map((s) => ({
    ...s, nights: stop.nights, checkinTime: s.checkin || "14:00–15:00", checkoutTime: s.checkout || "11:00",
    total: s.perPersonNight == null ? null : s.perPersonNight * n * stop.nights,
    links: placeLinks(s.name, stop.city.name, s.lat, s.lon)
  }));
}

function pickFood(stop, f, near, used, meal) {
  const prefs = f.food.prefs.filter((p) => p !== "local");
  const supermarket = f.food.mode === "supermarkets" || (f.food.mode === "both" && meal === "lunch");
  let pool;
  if (supermarket) pool = stop.osm.shops.map((s) => ({ ...s, foodKind: "supermarket" }));
  else {
    const wv = stop.eat.filter((e) => e.type === "eat" && (meal !== "breakfast" || !e.tier || e.tier !== "lux" || f.budget === "lux"));
    const osm = stop.osm.food.filter((o) => (meal === "breakfast" ? o.kind === "cafe" : o.kind === "restaurant" || (o.kind === "fast_food" && f.budget !== "lux"))
      && !(o.brand && f.food.prefs.includes("local")));
    pool = [...wv.map((e) => ({ ...e, foodKind: "restaurant" })), ...osm.map((o) => ({ ...o, foodKind: o.kind }))];
    if (prefs.length) {
      const match = pool.filter((p) => prefs.every((pr) => (p.diet || []).includes(pr) || DIET_RE[pr]?.test(`${p.name} ${p.content || ""} ${p.cuisine || ""}`)));
      if (match.length) pool = match.map((m) => ({ ...m, dietOk: true }));
      else pool = pool.map((m) => ({ ...m, dietWarn: true }));
    }
    if (f.food.prefs.includes("local")) pool.sort((a, b) => (b.source === "wikivoyage") - (a.source === "wikivoyage"));
  }
  const cap = MEAL_EST[f.budget] * (meal === "breakfast" ? 1.5 : 3);
  pool = pool.filter((p) => p.lat != null && !used.has(p.name) && (f.budget === "lux" || !p.now || p.now.eurToday <= cap));
  if (!pool.length) return null;
  const ref = near || stop.city;
  // distance, plus a penalty (in km) for a different price class than the chosen one
  const ranked = pool.map((p) => ({ p, d: haversineKm(ref, p) + (p.source === "wikivoyage" ? -0.4 : 0) + (supermarket ? 0 : tierDist(foodTier(p), f.budget) * 1.5) })).sort((a, b) => a.d - b.d);
  const pick = ranked[0].p;
  used.add(pick.name);
  return pick;
}

function buildDays(plan, f) {
  const perDay = { relaxed: 2, balanced: 3, packed: 4 }[f.pace];
  let dayNo = 1;
  plan.stops.forEach((stop, si) => {
    const used = new Set(), usedFood = new Set();
    const stay = stop.stay?.[0] || (si > 0 ? plan.stops[si - 1].stay?.[0] : null);
    const home = stay?.lat != null ? stay : stop.city;
    const kinds = f.sightKinds;
    const pool = stop.sights
      .map((s) => ({ ...s, score: (kinds.includes(s.kind) ? 2 : kinds.length ? -1.5 : 0) + Math.log2(1 + (s.popularity || 0)) * 0.8 + (s.image ? 0.5 : 0) + (s.type === "see" ? 0.5 : 0) - Math.min(3, haversineKm(home, s) / 3) + sightTierBonus(s, f.budget) }))
      .sort((a, b) => b.score - a.score);
    for (let d = 0; d < stop.days; d++) {
      const date = addDays(parseDate(stop.from), d);
      const wd = date.getDay();
      const items = [];
      const arrival = si === 0 && d === 0;
      const transferIn = si > 0 && d === 0;
      const departure = si === plan.stops.length - 1 && d === stop.days - 1;
      let t = 9 * 60, cursor = home, budget = perDay;

      const flightIn = plan.flights.find((fl) => fl.stopIdx === si && fl.dir !== "back" && d === 0);
      const flightOut = departure ? plan.flights.find((fl) => fl.dir === "back") : null;
      const transfer = transferIn ? plan.transfers.find((tr) => tr.to === stop.city.name) : null;

      if (arrival || transferIn) {
        if (transferIn) items.push({ time: 9 * 60, kind: "stay", logistic: true, title: T("Напускане на {name}", { name: plan.stops[si - 1].stay?.[0]?.name || T("квартирата") }), note: T("Освобождаване до {time}", { time: plan.stops[si - 1].stay?.[0]?.checkoutTime || "11:00" }) });
        if (flightIn) {
          items.push(...flightItems(flightIn, f, stop.city.name));
          t = flightIn.arr + 30;
          const ap = flightIn.toAirports[0];
          items.push({ time: t, kind: "transit", title: T("Летище → център на {city}", { city: stop.city.name }), note: T("Вижте линка за актуален обществен транспорт/такси."), links: ap ? [{ label: T("Маршрут (Google Maps)"), url: directionsUrl(ap, home) }] : [] });
          t += 60;
        } else if (transfer) {
          const opt = transfer.transit?.[0];
          if (opt && f.transport !== "car") {
            const s = new Date(opt.start), e = new Date(opt.end);
            const sm = s.getHours() * 60 + s.getMinutes(), em = e.getHours() * 60 + e.getMinutes();
            items.push({ time: sm, end: em, kind: "transit", title: `${transfer.from} → ${transfer.to}`, place: opt.legs.map((l) => `${modeBg(l.mode)} ${l.route} (${l.agency})`).join(" + "),
              note: T("{n} прекачвания. Билети: {agencies}.", { n: opt.transfers, agencies: opt.legs.map((l) => l.agency).filter(Boolean).join(", ") || T("вижте линковете") }),
              links: [...opt.legs.filter((l) => l.fareUrl || l.agencyUrl).map((l) => ({ label: T("Билети {agency}", { agency: l.agency }), url: l.fareUrl || l.agencyUrl })), ...(transfer.transitLinks || []).slice(0, 1)] });
            t = Math.max(em + 30, 12 * 60);
          } else if (transfer.car) {
            items.push({ time: 10 * 60, end: 10 * 60 + transfer.car.sec / 60, kind: "car", title: T("С кола: {from} → {to}", { from: transfer.from, to: transfer.to }), place: T("{km} км", { km: transfer.car.km }),
              note: T("≈ {l} л гориво ≈ {cost} € (при {price} €/л).", { l: transfer.car.litres, cost: transfer.car.cost.toFixed(2), price: transfer.car.fuelPrice.toFixed(2) })
                + (transfer.car.fuelAuto ? " " + T("Актуална цена за дестинацията ({source}).", { source: transfer.car.fuelInfo.map((x) => x.source).filter(Boolean).join(", ") }) : transfer.car.fuelEstimated ? " " + T("Ориентировъчна цена — няма актуални данни.") : ""),
              priceEur: transfer.car.cost / plan.form.travellers.length, estimated: transfer.car.fuelEstimated });
            t = Math.max(10 * 60 + transfer.car.sec / 60 + 30, 12 * 60);
          } else {
            items.push({ time: 10 * 60, kind: "transit", title: `${transfer.from} → ${transfer.to}`, note: T("Няма данни за разписание — вижте линковете."), links: transfer.transitLinks });
            t = 14 * 60;
          }
        }
        if (stay) items.push({ time: Math.max(t, 14 * 60), kind: "stay", title: T("Настаняване: {name}", { name: stay.name }), name: stay.name, place: stay.address || stop.city.name, lat: stay.lat, lon: stay.lon,
          note: T("Настаняване от {time}", { time: stay.checkinTime }), priceEur: stay.perPersonNight != null ? stay.perPersonNight * stop.nights : null, priceText: stay.price, priceYear: stay.priceObj ? stay.priceYear : null, priceObj: null, links: stay.links?.slice(0, 2), url: stay.url });
        budget = Math.min(perDay, t < 12 * 60 ? 3 : t < 15 * 60 ? 2 : t < 17 * 60 ? 1 : 0);
        if (t < 14 * 60 && stay) items.push({ time: t, kind: "stay", logistic: true, title: T("Оставяне на багажа в квартирата"), note: T("Повечето хотели пазят багаж преди часа за настаняване.") });
        t += 30;
      }

      if (!arrival && !transferIn && f.food.meals.includes("breakfast")) {
        const b = pickFood(stop, f, home, usedFood, "breakfast");
        items.push(foodItem(b, 8 * 60, "breakfast", f));
      }

      if (f.tour !== "none" && ((stop.days > 1 && d === 1) || (stop.days === 1 && d === 0)) && !departure) {
        items.push({ time: t, end: t + 150, kind: "tour", title: f.tour === "group" ? T("Групова пешеходна обиколка на {city}", { city: stop.city.name }) : T("Обиколка с частен местен гид — {city}", { city: stop.city.name }),
          note: f.tour === "group" ? T("Безплатни обиколки (на бакшиш) в GuruWalk или платени групови турове (≈ 15–40 €).") : T("Частен гид — обикновено 120–300 € за група до 3 часа."),
          priceEur: f.tour === "group" ? 0 : 200 / plan.form.travellers.length, links: tourLinks(stop.city.page || stop.city.name, isoDate(date), isoDate(date), f.tour, stop.code, f.budget, enName.of(stop.code), plan.form.travellers.length, stop.city.name).slice(0, 2) });
        t += 180; budget--;
      }

      let lunched = t >= 14 * 60 || !f.food.meals.includes("lunch");
      if (departure) budget = flightOut ? (f.pace === "packed" ? 1 : 0) : 1;
      let count = 0;
      while (count < budget) {
        const cand = pool.filter((s) => !used.has(s.name) && !s.closed.includes(wd));
        if (!cand.length) break;
        const top = cand.slice(0, 8).sort((a, b) => haversineKm(cursor, a) - haversineKm(cursor, b));
        const s = top[0];
        if (!lunched && t >= 12 * 60) {
          const near = f.food.near === "hotel" ? home : cursor;
          items.push(foodItem(pickFood(stop, f, near, usedFood, "lunch"), t, "lunch", f, near));
          t += 75; lunched = true;
        }
        const km = haversineKm(cursor, s);
        const moveMin = km < 1.5 ? Math.round(km / 4.5 * 60) : Math.round(km / 18 * 60 + 10);
        t += moveMin;
        const hours = SIGHT_HOURS[s.kind] || 1.5;
        items.push({ time: t, end: t + hours * 60, kind: "sight", title: s.name, name: s.name, place: s.address || s.city, lat: s.lat, lon: s.lon, sightKind: s.kind,
          hours: s.hours, priceObj: s.priceObj, priceEur: s.now?.eurToday ?? null, priceOld: s.now?.factor && s.now.eur > 0 ? s.now.eur : null, priceYear: s.priceYear, priceText: s.price, desc: s.content, image: s.image, wikidata: s.wikidata, url: s.official || s.url, official: !!s.official,
          discount: discountFor(s, plan.form), move: km > 0.05 ? { km: +km.toFixed(1), min: moveMin, mode: km < 1.5 ? T("пеша") : T("градски транспорт"), url: directionsUrl(cursor, s, km < 1.5 ? "walking" : "transit") } : null,
          links: placeLinks(s.name, s.city, s.lat, s.lon) });
        used.add(s.name);
        cursor = s;
        t += hours * 60 + 15;
        count++;
      }
      if (!lunched && !departure) {
        const near = f.food.near === "hotel" ? home : cursor;
        items.push(foodItem(pickFood(stop, f, near, usedFood, "lunch"), Math.max(t, 12 * 60 + 30), "lunch", f, near));
        t = Math.max(t, 12 * 60 + 30) + 75;
      }
      const lateArrival = (arrival || transferIn) && t >= 21 * 60;
      if (!departure && count < budget && t < 17 * 60) items.push({ time: t, kind: "free", free: true, title: T("Свободно време в {city}", { city: stop.city.name }), note: T("Разходка, пазаруване или още идеи от раздел „Забележителности“.") });

      if (departure) {
        const co = stay || stop.stay?.[0];
        items.push({ time: 8 * 60 + 30, kind: "stay", logistic: true, title: T("Освобождаване на {name}", { name: co?.name || T("квартирата") }), note: T("До {time}", { time: co?.checkoutTime || "11:00" }) });
        if (flightOut) {
          const ap = flightOut.fromAirports[0];
          items.push({ time: flightOut.dep - 150, kind: "transit", title: T("Към летище {name}", { name: ap?.name || "" }).trim(), links: ap ? [{ label: T("Маршрут (Google Maps)"), url: directionsUrl(cursor, ap) }] : [] });
          items.push(...flightItems(flightOut, f, f.origin));
        } else {
          items.push({ time: 12 * 60, kind: "transit", title: T("Връщане към {place}", { place: f.origin }), links: transitLinks(stop.city.page || stop.city.name, f.origin, isoDate(date), stop.code, f.budget) });
        }
      } else if (f.food.meals.includes("dinner") && !lateArrival) {
        const near = f.food.near === "hotel" ? home : cursor;
        items.push(foodItem(pickFood(stop, f, near, usedFood, "dinner"), Math.max(t, 19 * 60 + 30), "dinner", f, near));
      }
      items.sort((a, b) => a.time - b.time);
      const hol = plan.countries.find((c) => c.code === stop.code)?.holidays.find((h) => h.date === isoDate(date));
      plan.days.push({ n: dayNo++, date: isoDate(date), city: stop.city.name, code: stop.code, items, holiday: hol ? (hol.localName + (hol.name !== hol.localName ? ` (${hol.name})` : "")) : null,
        weather: weatherFor(stop.weather, isoDate(date), d) });
    }
  });
}

// budget → free/cheap sights first; lux → premium (paid) experiences are not pushed down.
function sightTierBonus(s, budget) {
  const eur = s.now?.eurToday ?? (s.priceObj?.amount === 0 ? 0 : null);
  if (eur == null) return 0;
  const tier = priceTier(eur, "sight");
  if (budget === "budget") return eur === 0 ? 1.2 : tier === "lux" ? -1.5 : tier === "mid" ? -0.5 : 0.4;
  if (budget === "lux") return tier === "lux" ? 0.8 : tier === "mid" ? 0.4 : 0;
  return tier === "mid" ? 0.3 : 0;
}

// Timeline items for one flight leg — the SAME data as in the "Полети" tab: a connection (each segment + the layover),
// a direct line confirmed by the airport route tables, or an explicit "no flight found" (no invented direct flight).
// Times are local and indicative (the route tables have no timetables) — exact times/prices are in the search links.
function flightItems(fl, f, destLabel) {
  const priceNote = T("Цена: ≈ {price} € на човек в едната посока — ОЦЕНКА по разстояние и избрания клас; точната цена е в линковете.", { price: fl.priceEst });
  const tz = (m) => (m >= 1440 ? " " + T("(+1 ден)") : "");
  const airLinks = (list, max = 4) => (list || []).slice(0, max).map((a) => ({ label: a.name, url: a.url }));
  const c = fl.connections?.[0];
  if (c) {
    const out = [];
    c.segs.forEach((sg, i) => {
      out.push({ time: sg.dep, end: sg.arr, kind: "flight", flightStatus: "connection", title: T("Полет {i}/{n}: {from} → {to}", { i: i + 1, n: c.segs.length, from: sg.from, to: sg.to }), place: `${sg.fromName} → ${sg.toName}`,
        lat: i ? c.hub.lat : fl.fromAirports[0]?.lat, lon: i ? c.hub.lon : fl.fromAirports[0]?.lon,
        note: T("≈ {h} ч {m} мин, {km} км. Авиокомпании по линията: {airlines}. Кацане {arr}{tz} местно време.", { h: Math.floor(sg.min / 60), m: sg.min % 60, km: sg.km, airlines: sg.airlines.map((a) => a.name).join(", ") || "—", arr: fmtHM(sg.arr), tz: tz(sg.arr) }) + " " + T("Часовете са примерни.") + (i === 0 ? " " + priceNote : ""),
        priceEur: i === 0 ? fl.priceEst : null, estimated: i === 0, inTicket: i > 0, priceText: i === 0 ? T("оценка по разстояние") : T("включено в билета (отсечка 1)"),
        links: [...airLinks(sg.airlines), ...(i === 0 ? c.links : [])] });
      if (i < c.segs.length - 1) out.push({ time: sg.arr, end: sg.arr + c.layover, kind: "transit", title: T("Прекачване в {hub} ({h} ч {m} мин)", { hub: c.hub.iata, h: Math.floor(c.layover / 60), m: c.layover % 60 }), place: c.hub.name, inTicket: true, note: T("Проверете дали багажът е чекиран до крайната дестинация и дали е нужна транзитна виза.") });
    });
    return out;
  }
  const from = fl.viaAirport?.iata || fl.fromAirports[0]?.iata || fl.fromLabel, to = fl.toAirports[0]?.iata || destLabel;
  const place = `${fl.viaAirport?.name || fl.fromAirports[0]?.name || fl.fromLabel} → ${fl.toAirports[0]?.name || destLabel}`;
  const times = fl.tzShift ? T("Часовете са по местно време (часова разлика {shift} ч); кацане {arr}{tz}.", { shift: `${fl.tzShift > 0 ? "+" : ""}${fl.tzShift / 60}`, arr: fmtHM(fl.arr), tz: tz(fl.arr) }) : T("Часовете са по местно време; кацане {arr}{tz}.", { arr: fmtHM(fl.arr), tz: tz(fl.arr) });
  if (fl.routeAware) {
    return [{ time: fl.dep, end: fl.arr, kind: "flight", flightStatus: "direct", title: T("Полет {from} → {to}", { from, to }), place, lat: fl.toAirports[0]?.lat, lon: fl.toAirports[0]?.lon,
      note: T("Директна линия (по таблиците с линии на летищата в Уикипедия): {airlines}.", { airlines: fl.airlines.map((a) => a.name).join(", ") }) + " "
        + T("Директен полет ≈ {h} ч {m} мин, {km} км.", { h: Math.floor(fl.estMinutes / 60), m: fl.estMinutes % 60, km: fl.km }) + " " + times + " " + T("Часовете са примерни.") + " " + priceNote,
      priceEur: fl.priceEst, estimated: true, priceText: T("оценка по разстояние"), links: [...airLinks(fl.airlines), ...fl.links.slice(0, 2)] }];
  }
  // Нито директна линия, нито връзка през хъб в данните → казваме го изрично (без измислен „директен полет“).
  return [{ time: fl.dep, end: fl.arr, kind: "flight", flightStatus: "none", title: T("Полет {from} → {to} — не е намерен в данните", { from, to }), place, lat: fl.toAirports[0]?.lat, lon: fl.toAirports[0]?.lon,
    note: T("Не е намерен директен полет, нито връзка през голямо летище-хъб в данните за линиите (Уикипедия). Часът и цената са само ориентир за планиране — проверете в търсачките дали и как може да се лети.") + " " + times,
    priceEur: fl.priceEst, estimated: true, priceText: T("ориентир — полетът не е потвърден"), links: fl.links.slice(0, 3) }];
}
const fmtHM = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(Math.round(m % 60)).padStart(2, "0")}`;

function weatherFor(w, date, idx) {
  if (!w?.daily?.time) return null;
  const i = w.kind === "forecast" ? w.daily.time.indexOf(date) : idx;
  if (i < 0 || i >= w.daily.time.length) return null;
  return { kind: w.kind, max: w.daily.temperature_2m_max[i], min: w.daily.temperature_2m_min[i], rain: w.daily.precipitation_sum[i], code: w.daily.weather_code[i] };
}

function discountFor(s, f) {
  const hints = [...s.discount];
  const ages = f.travellers.map((t) => t.age);
  if (ages.some((a) => a < 18)) hints.push(T("Деца/младежи: много музеи са безплатни или с намаление до 18 г. — питайте на касата."));
  if (f.travellers.some((t) => t.student)) hints.push(T("Студенти: носете студентска карта (ISIC) за намаление."));
  if (f.travellers.some((t) => t.pensioner)) hints.push(T("Пенсионери: често има намалени билети — носете пенсионерска карта или документ за самоличност."));
  else if (ages.some((a) => a >= 65)) hints.push(T("Пенсионери 65+: често има намалени билети."));
  if (f.disabled || f.travellers.some((t) => t.disabled)) hints.push(T("Хора с увреждания (+ придружител): често безплатен вход."));
  if (f.travellers.some((t) => t.refugee)) hints.push(T("Бежанци/лица с международна закрила: някои музеи и градски транспорт предлагат безплатен или намален достъп — носете документа си."));
  if (/first sunday|1st sunday/i.test(s.price + s.hours)) hints.push(T("Безплатен вход в първата неделя на месеца."));
  return [...new Set(hints)].slice(0, 5);
}

const MEAL_LABEL = { breakfast: "Закуска", lunch: "Обяд", dinner: "Вечеря" };
function foodItem(p, time, meal, f, near) {
  const label = T(MEAL_LABEL[meal] || meal);
  if (!p) return { time, end: time + 60, kind: "food", meal, free: true, title: T("{meal}: свободен избор", { meal: label }), note: T("Няма намерени места по зададените филтри наблизо — вижте раздел „Храна“."), priceEur: MEAL_EST[f.budget], estimated: true };
  const isShop = p.foodKind === "supermarket" || p.foodKind === "convenience";
  const pe = p.now ? p.now.eurToday : (isShop ? 8 : MEAL_EST[f.budget] * (meal === "breakfast" ? 0.4 : 1));
  const notes = [];
  if (p.cuisine) notes.push(T("Кухня: {cuisine}", { cuisine: p.cuisine }));
  if (p.diet?.length) notes.push(T("Подходящо: {diet}", { diet: p.diet.join(", ") }));
  if (p.dietWarn) notes.push(T("Няма потвърдени места по хранителните ви предпочитания наблизо — проверете менюто."));
  if (p.hours) notes.push(T("Работно време: {hours}", { hours: p.hours }));
  if (near && p.lat != null) notes.push(T("{km} км оттук", { km: haversineKm(near, p).toFixed(1) }));
  return { time, end: time + (isShop ? 30 : 75), kind: "food", meal, name: p.name, shop: isShop, title: isShop ? T("{meal}: {name} (супермаркет)", { meal: label, name: p.name }) : `${label}: ${p.name}`, place: p.address || "", lat: p.lat, lon: p.lon,
    priceEur: pe, priceObj: p.priceObj, priceOld: p.now?.factor && p.now.eur > 0 ? p.now.eur : null, priceYear: p.priceObj ? p.priceYear : null, priceText: p.price || (p.priceObj ? "" : T("ориентировъчно")), estimated: !p.priceObj, desc: p.content, note: notes.join(" · "), url: p.url, image: p.image, wikidata: p.wikidata,
    links: placeLinks(p.name, p.city || "", p.lat, p.lon).slice(0, 3) };
}

export function modeBg(m) {
  const k = ({ HIGHSPEED_RAIL: "Скоростен влак", LONG_DISTANCE: "Влак", REGIONAL_RAIL: "Регионален влак", REGIONAL_FAST_RAIL: "Бърз влак", NIGHT_RAIL: "Нощен влак", RAIL: "Влак",
    COACH: "Автобус", BUS: "Автобус", SUBWAY: "Метро", METRO: "Метро", TRAM: "Трамвай", FERRY: "Ферибот", SUBURBAN: "Крайградски влак", WALK: "Пеша", AIRPLANE: "Самолет", FUNICULAR: "Фуникуляр" })[m];
  return k ? T(k) : m;
}
