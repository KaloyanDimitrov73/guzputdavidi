import { enc } from "./util.js?v=2026-12-09";
import { t, LANG, locale } from "./i18n.js?v=2026-12-09";

// ---- which services actually cover which countries (avoids links that end in errors / empty results) ----
export const EUROPE = ["AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IS","IE","IT","LV","LT","LU","MT","NL","NO","PL","PT","RO","SK","SI","ES","SE","CH","GB","AL","BA","ME","MK","RS","TR","MD","UA","XK","LI","MC","SM","AD","VA"];
const COVER = {
  thefork: ["FR","ES","IT","PT","BE","NL","CH","AT","SE","DK"],
  omio: EUROPE,
  trainline: ["GB","FR","IT","ES","DE","AT","CH","BE","NL","PT","CZ","PL","SE","DK","IE","LU","HU","SK","SI","HR"],
  flixbus: [...EUROPE, "US", "CA", "BR", "CL", "MX"],
  twelvego: ["TH","VN","KH","LA","MY","ID","PH","SG","JP","KR","TW","MM","LK","IN","NP","CN","HK"],
  airbnbNo: ["CN","IR","KP","SY","CU"],
  tripcom: ["CN","HK","MO","TW","JP","KR","TH","SG","MY","VN","ID","PH"]
};
export const covers = (svc, code) => COVER[svc]?.includes(code);
export const slugify = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Withlocals: countries/cities from its public sitemap (country → "slug|city,city…"). No China, for example.
const WITHLOCALS = {"AL":"albania|tirana","AR":"argentina|buenos-aires","AM":"armenia|yerevan","AU":"australia|melbourne,nearby-experiences,sydney","AT":"austria|belvedere,salzburg,the-hofburg,vienna","BE":"belgium|antwerp,bruges,brussels,ghent","BG":"bulgaria|sofia","KH":"cambodia|siem-reap","CA":"canada|montreal,toronto,vancouver","CL":"chile|santiago","CO":"colombia|medellin","CR":"costa-rica|san-jose","HR":"croatia|dubrovnik,klis-fortress,krka-waterfalls,rijeka,split,trogir,vranjaca-cave,zadar,zagreb","CY":"cyprus|nicosia,paphos","CZ":"czech-republic|brno,christmas,prague","DK":"denmark|copenhagen","EC":"ecuador|quito","EG":"egypt|cairo","GB":"england|england/christmas,england/london,england/manchester,england/oxford,england/york,northern-ireland/belfast,scotland/edinburgh,scotland/glasgow","EE":"estonia|tallinn","FI":"finland|helsinki","FR":"france|avignon,bordeaux,champagne,dijon,lille,louvre,lyon,marseille,montpellier,nice,paris,strasbourg","DE":"germany|berlin,cologne,frankfurt,munich","GR":"greece|athens,corfu,firostefani,megalochori,mykonos,rhodes,santorini,thessaloniki","HK":"hong-kong|hong-kong","HU":"hungary|budapest","IS":"iceland|reykjavik","IN":"india|agra,goa,jaipur,mumbai,new-delhi,varanasi","ID":"indonesia|bali,surabaya","IE":"ireland|cork,dublin,galway","IT":"italy|bari,bologna,cagliari,catania,chianti-region,chianti-vineyards,como,duomo-di-siena,florence,la-spezia,lecce,livorno,lucca,milan,naples,palermo,pisa,ravenna,rome,siena,sorrento,syracuse,taormina,trieste,turin,venice,verona","JP":"japan|fukui,fukuoka,hiroshima,kanazawa,kobe,kyoto,nagasaki,nara,osaka,sapporo,takayama,tokyo,yokohama","LV":"latvia|riga","LT":"lithuania|vilnius","MY":"malaysia|kuala-lumpur,penang","MT":"malta|valletta","MX":"mexico|guadalajara,guanajuato,merida,mexico-city,oaxaca,playa-del-carmen","MA":"morocco|agadir,casablanca,fes,marrakech,tangier","NZ":"new-zealand|","MK":"north-macedonia|skopje","NO":"norway|bergen,oslo","OM":"oman|muscat,muttrah,muttrah-souk,nizwa,nizwa-fort,nizwa-souk,sur,wadi-bani-khaled","PA":"panama|panama-city","PE":"peru|cusco,lima","PH":"philippines|casa-manila,cebu,hacienda-escudero,manila,pagsanjan,santa-ana,tagaytay","PL":"poland|gdansk,krakow,warsaw","PT":"portugal|cascais,coimbra,funchal,lisbon,porto,sintra","ZA":"republic-of-south-africa|cape-town,johannesburg","RO":"romania|bucharest","RS":"serbia|belgrade","SG":"singapore|singapore","SI":"slovenia|ljubljana","KR":"south-korea|busan,jeju-city,seoul","ES":"spain|alicante,barcelona,bilbao,cadiz,cordoba,denia,flamenco,granada,madrid,malaga,montserrat,nearby-experiences,palma-de-mallorca,salamanca,san-sebastian,segovia,seville,valencia","LK":"sri-lanka|colombo,kandy","SE":"sweden|gothenburg,stockholm","CH":"switzerland|basel,bern,geneva,giessbach-waterfall,lindenhof,lucerne","TW":"taiwan|taipei","TH":"thailand|bangkok,chiang-mai,chiang-rai,phuket","NL":"the-netherlands|amsterdam,anne-frank,positive-impact,rotterdam,utrecht","TR":"turkey|antalya,bursa,istanbul,izmir","AE":"united-arab-emirates|abu-dhabi,abu-dhabi-souk,dubai,ferrari-world","US":"united-states|boston,chicago,new-york-city,san-francisco","UY":"uruguay|montevideo","VN":"vietnam|cu-chi-tunnels,da-nang,halong-bay,hanoi,ho-chi-minh-city,hoi-an,hue,nha-trang"};
export function withlocalsUrl(code, cityEn) {
  const w = WITHLOCALS[code];
  if (!w) return null;
  const [slug, list] = w.split("|");
  const cs = slugify(cityEn), hit = list.split(",").find((c) => c === cs || c.endsWith("/" + cs));
  return `https://www.withlocals.com/experiences/${hit && hit.includes("/") ? hit : hit ? `${slug}/${hit}` : slug}/`;
}
const siteSearch = (site, q) => `https://www.google.com/search?q=${enc(`site:${site} ${q}`)}`;

const yymmdd = (s) => s.slice(2).replace(/-/g, "");
const CABIN = { budget: ["economy", "икономична"], mid: ["premiumeconomy", "премиум икономична"], lux: ["business", "бизнес"] };
const hlBooking = () => (LANG === "en" ? "en-gb" : LANG);

// Rough one-way fare per person by distance and cabin (used only when no live fare exists; always labelled "оценка").
export function estFlightPrice(km, budget) {
  const eco = km < 1500 ? 35 + 0.07 * km : km < 4000 ? 60 + 0.06 * km : 120 + 0.045 * km;
  return Math.round(eco * ({ budget: 1, mid: 1.7, lux: 3.6 }[budget] || 1));
}
// Multi-city search for a connection (each segment on its own date).
export function connectionLinks(segs, adults, childAges, budget) {
  const [cabin] = CABIN[budget] || CABIN.budget;
  const kids = childAges.length;
  const kayak = `https://www.kayak.com/flights/${segs.map((s) => `${s.from}-${s.to}/${s.date}`).join("/")}/${cabin === "premiumeconomy" ? "premium" : cabin}/${adults}adults${kids ? `/children-${childAges.join("-")}` : ""}?sort=${budget === "budget" ? "price_a" : "bestflight_a"}`;
  const gq = `Flights from ${segs[0].from} to ${segs.at(-1).to} via ${segs.slice(0, -1).map((s) => s.to).join(", ")} on ${segs[0].date} ${cabin === "premiumeconomy" ? "premium economy" : cabin}`;
  return [{ label: t("Kayak – точно тази връзка ({route})", { route: `${segs.map((s) => s.from).join("–")}–${segs.at(-1).to}` }), url: kayak }, { label: t("Google Flights – с прекачване"), url: `https://www.google.com/travel/flights?q=${enc(gq)}&hl=${LANG}` }];
}

export function flightSearchLinks({ from, to, date, ret, adults, childAges, budget, flex, oneWay }) {
  const [cabin, cabinBg] = CABIN[budget] || CABIN.budget;
  const kids = childAges.length;
  const links = [];
  const gq = `Flights from ${from} to ${to} on ${date}${oneWay ? " one way" : ` returning ${ret}`} ${cabin === "premiumeconomy" ? "premium economy" : cabin} ${adults} adults${kids ? ` ${kids} children` : ""}`;
  links.push({ label: `Google Flights (${t(cabinBg)})`, url: `https://www.google.com/travel/flights?q=${enc(gq)}&hl=${LANG}` });
  if (/^[A-Z]{3}$/.test(from) && /^[A-Z]{3}$/.test(to)) {
    const sky = `https://www.skyscanner.net/transport/flights/${from.toLowerCase()}/${to.toLowerCase()}/${yymmdd(date)}/${oneWay ? "" : yymmdd(ret) + "/"}?adultsv2=${adults}&cabinclass=${cabin}${kids ? `&childrenv2=${childAges.join("%7C")}` : ""}&rtn=${oneWay ? 0 : 1}&locale=${locale()}`;
    links.push({ label: "Skyscanner", url: sky });
    if (flex >= 7) links.push({ label: t("Skyscanner – целия месец (най-евтин ден)"), url: `https://www.skyscanner.net/transport/flights/${from.toLowerCase()}/${to.toLowerCase()}/${yymmdd(date).slice(0, 4)}/${oneWay ? "" : yymmdd(ret).slice(0, 4) + "/"}?adultsv2=${adults}&cabinclass=${cabin}&rtn=${oneWay ? 0 : 1}` });
    const f3 = Math.min(flex, 3);
    const fx = f3 ? `-flexible-${f3}day${f3 > 1 ? "s" : ""}` : "";
    links.push({ label: f3 ? t("Kayak (±{n} дни)", { n: f3 }) : "Kayak", url: `https://www.kayak.com/flights/${from}-${to}/${date}${fx}${oneWay ? "" : `/${ret}${fx}`}/${cabin === "premiumeconomy" ? "premium" : cabin}/${adults}adults${kids ? `/children-${childAges.join("-")}` : ""}?sort=${budget === "budget" ? "price_a" : "bestflight_a"}` });
  }
  return links;
}

export const FALLBACK_AIRLINES = [
  { name: "Wizz Air", url: "https://wizzair.com/bg-bg", lowCost: true },
  { name: "Ryanair", url: "https://www.ryanair.com", lowCost: true },
  { name: "easyJet", url: "https://www.easyjet.com", lowCost: true },
  { name: "Pegasus", url: "https://www.flypgs.com", lowCost: true },
  { name: "Bulgaria Air", url: "https://www.air.bg", lowCost: false },
  { name: "Aegean Airlines", url: "https://en.aegeanair.com", lowCost: false },
  { name: "Lufthansa", url: "https://www.lufthansa.com", lowCost: false },
  { name: "Austrian Airlines", url: "https://www.austrian.com", lowCost: false },
  { name: "Turkish Airlines", url: "https://www.turkishairlines.com", lowCost: false },
  { name: "LOT Polish Airlines", url: "https://www.lot.com", lowCost: false },
  { name: "Emirates", url: "https://www.emirates.com", lowCost: false },
  { name: "Qatar Airways", url: "https://www.qatarairways.com", lowCost: false }
];

const BOOKING_TYPE = { hotel: 204, apartment: 201, hostel: 203, guest_house: 216, motel: 205 };
export function stayLinks(city, checkin, checkout, adults, childAges, types, code, budget = "mid") {
  const kidsQ = childAges.map((a) => `&age=${a}`).join("");
  const cls = { budget: ["class%3D1", "class%3D2", "class%3D0"], mid: ["class%3D3"], lux: ["class%3D4", "class%3D5"] }[budget] || [];
  const nflt = [...types.filter((t) => BOOKING_TYPE[t]).map((t) => `ht_id%3D${BOOKING_TYPE[t]}`), ...cls].join("%3B");
  const order = budget === "budget" ? "price" : budget === "lux" ? "class" : "popularity";
  const tierBg = { budget: "най-евтините първо", mid: "3★, по популярност", lux: "4–5★ първо" }[budget];
  const out = [{ label: `Booking.com (${t(tierBg)})`, url: `https://www.booking.com/searchresults.${hlBooking()}.html?ss=${enc(city)}&checkin=${checkin}&checkout=${checkout}&group_adults=${adults}&group_children=${childAges.length}${kidsQ}&no_rooms=${Math.max(1, Math.ceil(adults / 2))}&order=${order}${nflt ? `&nflt=${nflt}` : ""}` }];
  if (covers("tripcom", code)) out.push({ label: t("Trip.com – хотели (най-пълно покритие в Азия)"), url: `https://www.trip.com/hotels/list?city=0&keyword=${enc(city)}&checkin=${checkin.replace(/-/g, "/")}&checkout=${checkout.replace(/-/g, "/")}&adult=${adults}&children=${childAges.length}` });
  if (types.includes("apartment") && !COVER.airbnbNo.includes(code)) out.push({ label: "Airbnb", url: `https://www.airbnb.com/s/${enc(city)}/homes?checkin=${checkin}&checkout=${checkout}&adults=${adults}&children=${childAges.length}${budget === "budget" ? "&price_max=80" : budget === "lux" ? "&price_min=200" : ""}` });
  if (types.includes("hostel") || budget === "budget") out.push({ label: "Hostelworld", url: `https://www.hostelworld.com/search?search_keywords=${enc(city)}&from=${checkin}&to=${checkout}&guests=${adults + childAges.length}` });
  if (types.includes("motel") || types.includes("hotel")) out.push({ label: "Expedia", url: `https://www.expedia.com/Hotel-Search?destination=${enc(city)}&startDate=${checkin}&endDate=${checkout}&adults=${adults}&sort=${budget === "budget" ? "PRICE_LOW_TO_HIGH" : budget === "lux" ? "PRICE_HIGH_TO_LOW" : "RECOMMENDED"}` });
  out.push({ label: t("All inclusive оферти (Booking)"), url: `https://www.booking.com/searchresults.${hlBooking()}.html?ss=${enc(city)}&checkin=${checkin}&checkout=${checkout}&group_adults=${adults}&nflt=mealplan%3D4&order=${order}` });
  return out;
}

export const placeLinks = (name, city, lat, lon) => [
  { label: "Google", url: `https://www.google.com/search?hl=${LANG}&q=${enc(`${name} ${city}`)}` },
  { label: t("Отзиви в Google Maps"), url: `https://www.google.com/maps/search/?api=1&query=${enc(`${name} ${city}`)}&hl=${LANG}` },
  { label: "Tripadvisor", url: `https://www.tripadvisor.com/Search?q=${enc(`${name} ${city}`)}` },
  { label: t("Видео (YouTube)"), url: `https://www.youtube.com/results?search_query=${enc(`${name} ${city}`)}` },
  lat != null ? { label: "OpenStreetMap", url: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}` } : null
].filter(Boolean);

export const directionsUrl = (a, b, mode = "transit") => `https://www.google.com/maps/dir/?api=1&origin=${a.lat},${a.lon}&destination=${b.lat},${b.lon}&travelmode=${mode}`;

// Дати и място са попълнени предварително: вземане на колата в първата държава (летището на пристигане или първия град).
const vav = (name) => LANG === "bg" ? `${/^[вф]/i.test(name) ? "във" : "в"} ${name}` : t("в {place}", { place: name });   // „във Франция“, „в Италия“ (само на български)
const dmy = (iso) => iso.split("-").reverse().join(".");
const mdy = (iso) => { const [y, m, d] = iso.split("-"); return `${m}/${d}/${y}`; };
export function carRentalLinks({ city, country, iata, from, to, code, cityBg = "", countryBg = "" }) {
  const loc = [city, country].filter(Boolean).join(", ");
  const where = iata ? `${t("летище")} ${iata}` : loc;
  const whereBg = iata ? `${t("летище")} ${iata}` : [cityBg || city, countryBg].filter(Boolean).join(", ");
  const dates = `${dmy(from)}–${dmy(to)}`;
  return [
    { label: t("Kayak – коли под наем ({where}, {dates})", { where: whereBg, dates }), url: `https://www.kayak.com/cars/${iata || enc(loc.replace(/, /g, ",")).replace(/%2C/g, ",")}/${from}/${to}` },
    { label: t("Expedia – коли под наем ({where}, {dates})", { where: whereBg, dates }), url: `https://www.expedia.com/carsearch?locn=${enc(iata || loc)}&date1=${enc(mdy(from))}&date2=${enc(mdy(to))}&time1=1000AM&time2=1000AM` },
    country && city ? { label: t("DiscoverCars – {place} (датите се избират на страницата)", { place: [cityBg || city, countryBg].filter(Boolean).join(", ") }), url: `https://www.discovercars.com/${slugify(country)}/${slugify(city)}` } : null,
    { label: t("Google: коли под наем {where} {dates}", { where: whereBg, dates }), url: `https://www.google.com/search?hl=${LANG}&q=${enc(`${t("коли под наем")} ${where} ${dmy(from)} – ${dmy(to)}`)}` },
    code === "BG" ? { label: `Google: Top Rent A Car ${cityBg || city} ${dmy(from)}–${dmy(to)}`, url: siteSearch("toprentacar.bg", `${city} ${dmy(from)}`) } : null
  ].filter(Boolean);
}

export function transitLinks(from, to, date, code, budget = "mid") {
  const out = [];
  if (covers("flixbus", code)) out.push({ k: "cheap", label: t("FlixBus (автобуси, обикновено най-евтино)"), url: "https://www.flixbus.com/" });
  if (covers("twelvego", code)) out.push({ k: "cheap", label: t("12Go (влакове, автобуси, фериботи в Азия)"), url: `https://12go.asia/en/travel/${slugify(from)}/${slugify(to)}?date=${date}` });
  if (covers("omio", code)) out.push({ k: "all", label: t("Omio (влакове и автобуси, цени)"), url: `https://www.omio.com/search?departure=${enc(from)}&arrival=${enc(to)}&date=${date}` });
  if (covers("trainline", code)) out.push({ k: "fast", label: t("Trainline (влакове)"), url: "https://www.thetrainline.com" });
  out.push({ k: "all", label: t("Rome2Rio (всички варианти, по света)"), url: `https://www.rome2rio.com/s/${enc(from)}/${enc(to)}` });
  const rank = { budget: { cheap: 0, all: 1, fast: 2 }, mid: { all: 0, cheap: 1, fast: 1 }, lux: { fast: 0, all: 1, cheap: 2 } }[budget] || {};
  return out.sort((a, b) => (rank[a.k] ?? 1) - (rank[b.k] ?? 1));
}

// Гидове и турове: град + държава и датите на престоя са попълнени предварително.
export function tourLinks(city, from, to, kind, code, budget = "mid", country = "", adults = 1, cityBg = "") {
  const wl = withlocalsUrl(code, city);
  const cb = cityBg || city;
  const loc = [city, country].filter(Boolean).join(", ");
  to = to || from;
  const all = [
    { k: "group", p: 0, label: t("GuruWalk – безплатни пешеходни обиколки {inPlace} (бакшиш)", { inPlace: vav(cb) }), url: `https://www.guruwalk.com/${slugify(city)}` },
    { k: "group", p: 1, label: t("GetYourGuide – турове {inPlace}, {dates}", { inPlace: vav(cb), dates: `${dmy(from)}–${dmy(to)}` }), url: `https://www.getyourguide.com/s/?q=${enc(loc)}&date_from=${from}&date_to=${to}` },
    { k: "group", p: 1, label: t("Viator – турове и билети, {dates}", { dates: `${dmy(from)}–${dmy(to)}` }), url: `https://www.viator.com/searchResults/all?text=${enc(loc)}&startDate=${from}&endDate=${to}` },
    !COVER.airbnbNo.includes(code) ? { k: "guide", p: 1, label: t("Airbnb – преживявания с местни, {dates}", { dates: `${dmy(from)}–${dmy(to)}` }), url: `https://www.airbnb.com/s/${enc(loc.replace(/, /g, "--").replace(/ /g, "-"))}/experiences?checkin=${from}&checkout=${to}&adults=${adults}` } : null,
    { k: "guide", p: 2, label: t("ToursByLocals – частни гидове {inPlace} (търсене в сайта)", { inPlace: vav(cb) }), url: siteSearch("toursbylocals.com", `${loc} private tour`) },
    wl ? { k: "guide", p: 2, label: t("Withlocals – турове с местни {inPlace}", { inPlace: vav(cb) }), url: wl } : null,
    { k: "guide", p: 1, label: t("GetYourGuide – частни гидове, {dates}", { dates: `${dmy(from)}–${dmy(to)}` }), url: `https://www.getyourguide.com/s/?q=${enc(loc + " private tour")}&date_from=${from}&date_to=${to}` }
  ].filter(Boolean);
  // budget → free/cheap first; lux → private guides first
  const sorted = all.sort((a, b) => (budget === "lux" ? b.p - a.p : budget === "budget" ? a.p - b.p : 0));
  return kind === "none" ? sorted : sorted.filter((l) => l.k === kind);
}

const LOCAL_FOOD = {
  CN: (c) => [{ label: t("Dianping (大众点评) – най-популярните отзиви в Китай"), url: "https://www.dianping.com/" }],
  JP: (c) => [{ label: t("Tabelog – ресторанти в Япония"), url: `https://tabelog.com/en/rstLst/?sw=${enc(c)}` }],
  KR: (c) => [{ label: t("Naver Map – ресторанти"), url: `https://map.naver.com/p/search/${enc(c + " restaurant")}` }],
  US: (c) => [{ label: "Yelp", url: `https://www.yelp.com/search?find_desc=Restaurants&find_loc=${enc(c)}` }, { label: t("OpenTable (резервации)"), url: `https://www.opentable.com/s?term=${enc(c)}` }],
  CA: (c) => [{ label: "Yelp", url: `https://www.yelp.ca/search?find_desc=Restaurants&find_loc=${enc(c)}` }, { label: "OpenTable", url: `https://www.opentable.ca/s?term=${enc(c)}` }],
  GB: (c) => [{ label: t("OpenTable (резервации)"), url: `https://www.opentable.co.uk/s?term=${enc(c)}` }],
  IN: (c) => [{ label: "Zomato", url: `https://www.zomato.com/${slugify(c)}` }]
};
export function foodLinks(city, prefs, code, budget = "mid", local = "") {
  const tierQ = { budget: "cheap eats", mid: "restaurants", lux: "fine dining" }[budget];
  return [
    ...(LOCAL_FOOD[code]?.(code === "CN" || code === "JP" ? (local || city) : city) || []),
    covers("thefork", code) ? { label: t("TheFork (резервации, отстъпки)"), url: `https://www.thefork.com/search?cityName=${enc(city)}` } : null,
    { label: `Google Maps: ${t(({ budget: "евтини места", mid: "ресторанти", lux: "луксозни ресторанти" })[budget])}`, url: `https://www.google.com/maps/search/?api=1&query=${enc(`${prefs.filter((p) => p !== "local").join(" ")} ${tierQ} ${city}`)}&hl=${LANG}` },
    budget === "lux" ? { label: t("Ръководство Мишлен (търсене)"), url: siteSearch("guide.michelin.com", city) } : null,
    prefs.some((p) => ["vegetarian", "vegan"].includes(p)) ? { label: t("HappyCow (вегетариански/веган)"), url: `https://www.happycow.net/searchmap?location=${enc(city)}` } : null,
    { label: t("Tripadvisor ресторанти"), url: `https://www.tripadvisor.com/Search?q=${enc(city + " restaurants")}` }
  ].filter(Boolean);
}

const monthOf = (iso, lang) => iso ? new Date(`${iso}T12:00:00`).toLocaleDateString(lang, { month: "long" }) : "";
export const itineraryRefs = (countryEn, countryBg, days, start = "") => {
  const mEn = monthOf(start, "en"), mBg = monthOf(start, locale());
  const own = LANG === "en" ? [] : [{ label: mBg ? t("Google: „{country} {days} дни маршрут през {month}“", { country: countryBg, days, month: mBg }) : t("Google: „{country} {days} дни маршрут“", { country: countryBg, days }),
    url: `https://www.google.com/search?hl=${LANG}&q=${enc(`${countryBg} ${t("{days} дни маршрут", { days })} ${mBg}`)}` }];
  return [
    ...own,
    { label: `Google: "${countryEn} ${days} day itinerary${mEn ? ` in ${mEn}` : ""}"`, url: `https://www.google.com/search?q=${enc(`${countryEn} ${days} day itinerary ${mEn}`)}` },
    { label: `Lonely Planet – ${countryBg}`, url: `https://www.lonelyplanet.com/search?q=${enc(`${countryEn} itinerary`)}` },
    { label: `Wikivoyage – ${countryBg}`, url: `https://en.wikivoyage.org/wiki/${enc(countryEn.replace(/ /g, "_"))}` },
    { label: t("Reddit r/travel – {country}, {days} дни", { country: countryBg, days }) + (mBg ? `, ${mBg}` : ""), url: `https://www.reddit.com/r/travel/search/?q=${enc(`${countryEn} itinerary ${days} days ${mEn}`)}` }
  ];
};

// Local (non-Google) sources for public transport, by country. a/b: {name, local, lat, lon}
const L = (label, url) => ({ label, url });
const LOCAL_TRANSPORT = {
  CN: (a, b) => [
    L(t("Baidu Maps – обществен транспорт (百度地图)"), `https://api.map.baidu.com/direction?origin=${enc(a.local || a.name)}&destination=${enc(b.local || b.name)}&mode=transit&region=${enc(a.local || a.name)}&output=html&src=webapp.travelplanner.draft`),
    L(t("12306 – China Railway (официални влакови билети)"), "https://www.12306.cn/en/index.html"),
    a.lat != null && b.lat != null ? L("Amap / Gaode (高德地图)", `https://uri.amap.com/navigation?from=${a.lon},${a.lat},${enc(a.local || a.name)}&to=${b.lon},${b.lat},${enc(b.local || b.name)}&mode=bus&callnative=0`) : null,
    L(t("Trip.com – влакове в Китай (на английски)"), "https://www.trip.com/trains/china/"),
    L(t("China Highlights – разписания и цени на влакове"), "https://www.chinahighlights.com/china-trains/")
  ],
  JP: () => [L(t("Jorudan (разписания и цени)"), "https://world.jorudan.co.jp/mln/en/"), L("NAVITIME Transit", "https://japantravel.navitime.com/en/area/jp/route/"), L(t("JR Pass / JR групи"), "https://www.japanrailpass.net/en/")],
  KR: (a, b) => [a.lat != null ? L("Naver Map", `https://map.naver.com/p/directions/${a.lon},${a.lat},${enc(a.local || a.name)}/${b.lon},${b.lat},${enc(b.local || b.name)}/-/transit`) : L("Naver Map", "https://map.naver.com/"), L("Kakao Map", "https://map.kakao.com/"), L(t("Korail (влакове)"), "https://www.letskorail.com/")],
  RU: (a, b) => [L(t("Яндекс Карти – транспорт"), a.lat != null ? `https://yandex.ru/maps/?rtext=${a.lat},${a.lon}~${b.lat},${b.lon}&rtt=mt` : "https://yandex.ru/maps/"), L(t("РЖД (влакове)"), "https://www.rzd.ru/")],
  TR: () => [L(t("TCDD – влакове"), "https://ebilet.tcddtasimacilik.gov.tr/"), L(t("obilet – автобуси"), "https://www.obilet.com/en")],
  IN: () => [L(t("IRCTC – влакове"), "https://www.irctc.co.in/"), L("redBus", "https://www.redbus.in/")],
  TH: () => [L("12Go Asia", "https://12go.asia/en/travel/thailand"), L(t("Тайландски железници (SRT)"), "https://dticket.railway.co.th/")],
  VN: () => [L("12Go Asia", "https://12go.asia/en/travel/vietnam"), L(t("Виетнамски железници"), "https://dsvn.vn/")],
  DE: () => [L("Deutsche Bahn", "https://www.bahn.de/")], AT: () => [L("ÖBB", "https://www.oebb.at/")], CH: () => [L("SBB", "https://www.sbb.ch/")],
  FR: () => [L("SNCF Connect", "https://www.sncf-connect.com/")], IT: () => [L("Trenitalia", "https://www.trenitalia.com/"), L("Italo", "https://www.italotreno.com/")],
  ES: () => [L("Renfe", "https://www.renfe.com/"), L(t("ALSA (автобуси)"), "https://www.alsa.com/")], PT: () => [L("CP – Comboios de Portugal", "https://www.cp.pt/")],
  NL: () => [L("NS", "https://www.ns.nl/en")], BE: () => [L("SNCB", "https://www.belgiantrain.be/")], PL: () => [L("PKP Intercity", "https://www.intercity.pl/")],
  CZ: () => [L("České dráhy", "https://www.cd.cz/"), L("RegioJet", "https://regiojet.com/")], HU: () => [L("MÁV", "https://www.mavcsoport.hu/")],
  RO: () => [L("CFR Călători", "https://www.cfrcalatori.ro/")], GR: () => [L("Hellenic Train", "https://www.hellenictrain.gr/"), L(t("KTEL (автобуси)"), "https://ktelbus.com/")],
  BG: () => [L(t("БДЖ"), "https://www.bdz.bg/")], RS: () => [L("Srbija Voz", "https://srbijavoz.rs/")], HR: () => [L("HŽPP", "https://www.hzpp.hr/")],
  GB: () => [L("National Rail", "https://www.nationalrail.co.uk/")], IE: () => [L("Irish Rail", "https://www.irishrail.ie/")],
  US: () => [L("Amtrak", "https://www.amtrak.com/"), L("Greyhound", "https://www.greyhound.com/")], CA: () => [L("VIA Rail", "https://www.viarail.ca/")]
};
export function localTransportLinks(code, a, b, date) {
  const own = (LOCAL_TRANSPORT[code]?.(a, b) || []).filter(Boolean);
  const gm = a.lat != null && b.lat != null ? [L(t("Google Maps – обществен транспорт"), `https://www.google.com/maps/dir/?api=1&origin=${a.lat},${a.lon}&destination=${b.lat},${b.lon}&travelmode=transit&hl=${LANG}`)] : [];
  return [...own, ...gm, L("Moovit", "https://moovitapp.com/")];
}

// Reports from people who have actually travelled there (forums, blogs, travelogues).
const SUBREDDIT = { CN: "travelchina", JP: "JapanTravel", KR: "koreatravel", TH: "ThailandTourism", VN: "VietNam", IN: "travel", IT: "ItalyTravel", FR: "ParisTravelGuide", ES: "SpainTravel", GR: "GreeceTravel", TR: "TurkeyTravel", PT: "PortugalTravel", GB: "uktravel", US: "travel", MX: "MexicoTravel", ID: "indonesia", EG: "egypt", MA: "Morocco", PE: "PERU", BG: "bulgaria" };
// Форуми и пътеписи: държавата, броят дни и месецът на пътуването са попълнени в търсенето.
export function travellerReports(code, countryEn, countryBg, days, start = "") {
  const sub = SUBREDDIT[code] || "travel";
  const mEn = monthOf(start, "en"), mBg = monthOf(start, locale());
  const when = mBg ? `, ${mBg}` : "";
  return [
    L(t("Reddit r/{sub} – маршрути за {days} дни", { sub, days }) + when, `https://www.reddit.com/r/${sub}/search/?q=${enc(`${sub === "travel" ? countryEn + " " : ""}itinerary ${days} days ${mEn}`)}&restrict_sr=1&sort=top`),
    L(t("Reddit – разкази от пътувания {inPlace}", { inPlace: vav(countryBg) }) + when, `https://www.reddit.com/search/?q=${enc(`${countryEn} trip report ${mEn}`)}&sort=top`),
    L(t("Tripadvisor форум – {country}", { country: countryBg }) + when, `https://www.tripadvisor.com/Search?q=${enc(`${countryEn} ${mEn} itinerary`)}&searchSessionId=&ssrc=f`),
    EUROPE.includes(code) ? L(t("Rick Steves – форум за {country}", { country: countryBg }) + when, `https://community.ricksteves.com/travel-forum/search?query=${enc(`${countryEn} ${mEn}`)}`) : null,
    code === "CN" ? L(t("TravelChinaGuide – форум"), "https://www.travelchinaguide.com/forum/") : null,
    code === "JP" ? L(t("Japan Guide – форум"), "https://www.japan-guide.com/forum/") : null,
    L(t("Travellerspoint – блогове за {country}", { country: countryBg }), `https://www.travellerspoint.com/search.cfm?query=${enc(`${countryEn} ${mEn}`)}`),
    LANG === "en" ? null : L(t("Google: пътеписи „{country}“{when} (български)", { country: countryBg, when }), `https://www.google.com/search?hl=${LANG}&q=${enc(`${t("пътепис")} ${countryBg} ${mBg} ${t("{days} дни маршрут", { days })}`)}`),
    L(t("Google: блогове „{country} {days} дни{when}“", { country: countryEn, days, when }), `https://www.google.com/search?q=${enc(`${countryEn} ${days} days ${mEn} trip report blog`)}`),
    L(t("YouTube: влогове от {country}", { country: countryBg }) + when, `https://www.youtube.com/results?search_query=${enc(`${countryEn} ${mEn} travel vlog ${days} days itinerary`)}`)
  ].filter(Boolean);
}
