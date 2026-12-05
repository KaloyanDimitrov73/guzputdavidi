// Detailed day-by-day financial report of the itinerary (live or AI), opened in a print-ready window.
import { esc, fmtDate, fmtTime, CURR, fromEUR, fmtAmt, FX, countryName } from "./util.js?v=2026-12-09";
import { t, LANG, LANGS, locale } from "./i18n.js?v=2026-12-09";

const KIND = { flight: "Полет", transit: "Транспорт", car: "Гориво", sight: "Вход", food: "Храна", stay: "Настаняване", tour: "Гид/тур", free: "—" };
const PRICED_KINDS = ["flight", "transit", "car", "sight", "food", "stay", "tour"];
const LOGISTIC_RX = /^(Напускане|Освобождаване|Оставяне|Check-?out|Luggage|Gepäck|Auschecken|Выезд|Оставить багаж|Сдача)/i;

// Основание за цената → { code, text }; code "est" = оценка (отделно в сумите).
function basis(it) {
  if (it.inTicket) return { code: "ticket", text: t("включено в билета") };
  const vf = it.verify;
  if (vf?.state === "closed") return { code: "closed", text: t("⛔ вероятно затворено — проверете") };
  if (vf?.missing?.includes("price")) return { code: "missing", text: it.priceEur == null ? t("липсва надеждна информация") : t("от AI, непотвърдена — липсва надеждна информация") };
  if (vf?.priceFixed) return { code: "fixed", text: t("проверена онлайн: {src}", { src: vf.priceFixedSrc || "" }) };
  if (it.priceEur == null) return { code: "unknown", text: t("неизвестна — вижте линковете в приложението") };
  if (it.priceEur === 0) return { code: "free", text: t("безплатно") };
  if (it.fromAI && !vf?.priceFixed) return { code: "ai", text: t("AI (непотвърдено)") };
  if (it.estimated || /оценка|ориентировъчно/.test(it.priceText || "")) return { code: "est", text: t("оценка") };
  if (it.priceOld != null && it.priceYear) return { code: "year", text: t("цена от {y} г. + инфлация", { y: it.priceYear }) };
  if (it.priceYear) return { code: "year", text: t("цена от {y} г.", { y: it.priceYear }) };
  return { code: "src", text: t("по данни от източника") };
}

export function financeReport(plan) {
  const f = plan.form, n = f.travellers.length, home = CURR.home;
  const destCur = (code) => CURR.byCountry[code] || home;
  const both = (eur, code) => {
    if (eur == null) return ["—", "—"];
    const d = destCur(code);
    return [d === home ? "" : fmtAmt(fromEUR(eur, d), d), fmtAmt(fromEUR(eur, home), home)];
  };
  const cats = {}, totals = { exact: 0, est: 0, unknown: 0 };
  // AI plans: flights that are priced in the flights list but not in the day program are added to their day
  const extra = {};
  for (const fl of plan.flights || []) {
    const o = fl.options?.[0];
    if (o?.price_eur == null || plan.days.some((d) => d.date === fl.date && d.items.some((i) => i.kind === "flight" && i.priceEur != null))) continue;
    const m = /(\d{1,2}):(\d{2})/.exec(o.dep || o.segments?.[0]?.dep || "");
    (extra[fl.date] ||= []).push({ time: m ? +m[1] * 60 + +m[2] : 0, kind: "flight", title: t("Полет {from} → {to} ({airline})", { from: fl.fromAirports?.[0]?.iata || "", to: fl.toAirports?.[0]?.iata || "", airline: o.airline || "" }), priceEur: +o.price_eur, priceText: t("по данни от AI") });
  }
  const dayRows = plan.days.map((d) => {
    const items = [...(extra[d.date] || []), ...d.items].filter((it) => PRICED_KINDS.includes(it.kind) && !it.logistic && !LOGISTIC_RX.test(it.title || "")).sort((a, b) => a.time - b.time);
    let dayPP = 0;
    const rows = items.map((it) => {
      const eur = it.priceEur;
      const b = basis(it);
      if (eur != null) {
        dayPP += eur;
        const c = t(KIND[it.kind] || it.kind);
        cats[c] = (cats[c] || 0) + eur;
        if (b.code === "est") totals.est += eur; else totals.exact += eur;
      } else if (!it.inTicket) totals.unknown++;
      const [loc, hm] = both(eur, d.code);
      return `<tr class="${eur == null ? "unk" : ""}"><td>${fmtTime(it.time)}${it.time >= 1440 ? "<sup>+1</sup>" : ""}</td><td>${esc(it.title)}${it.place ? `<br><small>${esc(it.place)}</small>` : ""}</td><td>${KIND[it.kind] ? t(KIND[it.kind]) : ""}</td>
        <td class="r">${loc}</td><td class="r">${hm}</td><td class="r">${eur == null ? "—" : `× ${n}`}</td><td class="r"><b>${eur == null ? "—" : fmtAmt(fromEUR(eur * n, home), home)}</b></td><td><small>${esc(b.text)}</small></td></tr>`;
    }).join("");
    const [dl, dh] = both(dayPP, d.code);
    return { dayPP, html: `<h2>${t("Ден {n}", { n: d.n })} · ${fmtDate(d.date)} · ${esc(d.city)}, ${esc(countryName(d.code))}</h2>
      <table><thead><tr><th>${t("Час")}</th><th>${t("Позиция")}</th><th>${t("Вид")}</th><th class="r">${destCur(d.code) === home ? "" : t("Цена ({cur})", { cur: esc(destCur(d.code)) })}</th><th class="r">${t("Цена ({cur})", { cur: esc(home) })}</th><th class="r">${t("Хора")}</th><th class="r">${t("Общо за групата")}</th><th>${t("Основание")}</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="8"><small>${t("Няма платени позиции.")}</small></td></tr>`}</tbody>
      <tfoot><tr><td colspan="3">${t("Общо за деня")}</td><td class="r">${dl}</td><td class="r">${dh} ${t("/ човек")}</td><td></td><td class="r"><b>${fmtAmt(fromEUR(dayPP * n, home), home)}</b></td><td></td></tr></tfoot></table>` };
  });
  const totalPP = dayRows.reduce((a, d) => a + d.dayPP, 0);
  const codes = [...new Set(plan.days.map((d) => d.code))];
  const catRows = Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([c, v]) => `<tr><td>${esc(c)}</td><td class="r">${fmtAmt(fromEUR(v, home), home)}</td><td class="r">${fmtAmt(fromEUR(v * n, home), home)}</td><td class="r">${totalPP ? Math.round(v / totalPP * 100) : 0}%</td></tr>`).join("");
  const tier = { budget: "икономичен", mid: "среден", lux: "луксозен" }[f.budget];
  const html = `<!doctype html><html lang="${LANG}"><head><meta charset="utf-8"><title>${esc(t("Финансов отчет"))} – ${esc(LANGS[LANG].title)}</title>
  <style>
    body{font:13px/1.45 system-ui,sans-serif;color:#111;background:#fff;margin:24px}
    h1{font-size:20px;margin:0 0 4px} h2{font-size:15px;margin:22px 0 6px;border-bottom:2px solid #0b6e4f;padding-bottom:3px}
    table{width:100%;border-collapse:collapse;margin-bottom:6px} th,td{border:1px solid #ccc;padding:4px 6px;vertical-align:top;text-align:left}
    th{background:#eef5f1} .r{text-align:right;white-space:nowrap} tfoot td{background:#f6f6f6;font-weight:600} tr.unk td{color:#777}
    .sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin:12px 0} .sum div{border:1px solid #ccc;border-radius:6px;padding:8px} .sum b{display:block;font-size:17px}
    .note{color:#555;font-size:12px} button{font:inherit;padding:6px 14px;margin:8px 0;cursor:pointer}
    @media print{button{display:none} body{margin:10mm} h2{break-after:avoid} table{break-inside:auto} tr{break-inside:avoid}}
  </style></head><body>
  <button onclick="print()">${t("🖨 Печат / запис като PDF")}</button>
  <h1>${t("Финансов отчет по дни")}</h1>
  <div class="note">${plan.source === "ai" ? t("AI маршрут") : t("Маршрут от онлайн данни")} · ${esc(f.origin)} → ${esc(plan.countries.map((c) => c.name).join(", "))} · ${fmtDate(f.start)} – ${fmtDate(f.end)} · ${t("{n} пътник(а)", { n })} · ${t("клас: {tier}", { tier: t(tier) })} · ${t("генериран {date}", { date: new Date().toLocaleString(locale()) })}</div>
  <div class="sum">
    <div>${t("На човек")}<b>${fmtAmt(fromEUR(totalPP, home), home)}</b>${codes.length === 1 && destCur(codes[0]) !== home ? `<small>${fmtAmt(fromEUR(totalPP, destCur(codes[0])), destCur(codes[0]))}</small>` : ""}</div>
    <div>${t("За групата ({n})", { n })}<b>${fmtAmt(fromEUR(totalPP * n, home), home)}</b></div>
    <div>${t("От тях оценки")}<b>${fmtAmt(fromEUR(totals.est * n, home), home)}</b><small>${t("полети/храна без точна цена")}</small></div>
    <div>${t("Позиции без цена")}<b>${totals.unknown}</b><small>${t("не са включени в сумата")}</small></div>
  </div>
  <h2>${t("По категории")}</h2>
  <table><thead><tr><th>${t("Категория")}</th><th class="r">${t("На човек")}</th><th class="r">${t("За групата")}</th><th class="r">${t("Дял")}</th></tr></thead><tbody>${catRows}</tbody>
  <tfoot><tr><td>${t("Общо")}</td><td class="r">${fmtAmt(fromEUR(totalPP, home), home)}</td><td class="r">${fmtAmt(fromEUR(totalPP * n, home), home)}</td><td class="r">100%</td></tr></tfoot></table>
  ${dayRows.map((d) => d.html).join("")}
  <p class="note">${t("Цените са на човек, освен колоната „Общо за групата“. Настаняването е посочено в деня на настаняване за целия престой. „Оценка“ = изчислена по разстояние/клас или средна цена за храна — не е оферта. Старите цени са преизчислени с инфлацията (Световна банка). Валутни курсове: {date}. Не са включени: позициите без цена, местният транспорт в града, покупки и бакшиши.", { date: esc(FX.date || "—") })}</p>
  <p class="note">${esc(LANGS[LANG].title)} — Kaloyan Dimitrov, 2026</p>
  </body></html>`;
  const w = window.open("", "_blank");
  if (w) { w.document.open(); w.document.write(html); w.document.close(); return; }
  // pop-up blocked → download the report as an HTML file
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([html], { type: "text/html" })), download: "finansov-otchet.html" });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
