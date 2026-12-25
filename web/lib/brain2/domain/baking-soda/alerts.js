import fs from "fs";
import path from "path";
import { htmlToText } from "../../../htmlText";
import { indexboxCountries, loadCountryTable } from "./countryBacktest";
import { looRatios, modelPoints } from "./consumptionModel";
import { compareFigures, extractFigures } from "./reportScan";

// هشدارهای ناهمخوانی (۲۰۲۶-۱۲-۲۵): داده یا گزارش تازه در برابر آنچه مغز از قبل می‌داند. همه با کد و بدون هوش مصنوعی.
//   gdp_outlier   مصرف سرانه‌ی گزارش بسیار دور از انتظارِ GDP آن کشور
//   mass_balance  مصرف بیشتر از واردات، در کشوری که تولید داخلی ندارد
//   jump          عدد یک کشور نسبت به مقدار قبلی همان منبع جهش کرده
//   report        عدد متن یک گزارش با رقم ثبت‌شده‌ی پلتفرم نمی‌خواند
// هشدار حکم نیست: هیچ عددی را خودکار رد یا عوض نمی‌کند.

const dataDir = () => process.env.BRAIN_DATA_DIR || path.join(process.cwd(), "..", "data");
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ file, "utf-8")); } catch { return fallback; } };
const data = (name, fallback) => readJson(path.join(/* turbopackIgnore: true */ dataDir(), name), fallback);
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const r2 = (x) => Math.round(x * 100) / 100;

const LIMITS = { gdp: 2.5, balance: 1.3, jump: 1.3 };
const JUMP_DAYS = 60;
const JUMP_METRICS = {
  total_import_volume: "حجم واردات", import_total_tons: "حجم واردات", "trade_map.imports.quantity": "واردات (Trade Map)", per_capita_kg: "مصرف سرانه",
  "supply_stats.apparent_consumption_tons": "مصرف ظاهری", "supply_stats.per_capita_kg": "مصرف سرانه", "supply_stats.production_tons": "تولید داخلی",
  "real_trade_stats.imports_tons": "حجم واردات", "real_trade_stats.iran_share_pct": "سهم ایران", "market_analysis.supplier_hhi": "تمرکز تأمین‌کنندگان (هرفیندال)",
  "market_analysis.iran_import_potential_tons": "پتانسیل واردات از ایران",
};

const item = (key, group, subject, label, spread, members, period = null) => ({ natural_key: `alert|${group}|${key}`, kind: "alert", group, subject, label, period, spread: r2(spread), members });
const member = (key, metric, value, unit, source, period = null) => ({ claim_key: key, metric, value, unit, source, period });

export function tableAlerts(table = loadCountryTable(), skip = indexboxCountries()) {
  const out = [];
  const reported = new Set(table.filter((r) => r.truth.per_capita_kg > 0).map((r) => r.country));
  for (const p of looRatios(modelPoints(table, skip))) {
    if (!p.ratio || (p.ratio <= LIMITS.gdp && p.ratio >= 1 / LIMITS.gdp)) continue;
    const basis = reported.has(p.country) ? "مصرف سرانه‌ی گزارش" : "واردات تقسیم بر جمعیت";
    out.push(item(p.country, "gdp_outlier", p.country, `${basis} ${p.ratio > 1 ? "بسیار کمتر" : "بسیار بیشتر"} از انتظار بر پایه‌ی GDP سرانه است؛ صادرات مجدد، واردات ثبت‌نشده یا خطای برآورد را بررسی کنید.`, Math.max(p.ratio, 1 / p.ratio), [
      member(`known|${p.country}|per_capita`, basis, r2(p.kg), "کیلوگرم/نفر", "پروفایل کشور"), member(`model|${p.country}|per_capita`, "برآورد مدل GDP", r2(p.loo_kg), "کیلوگرم/نفر", "مدل GDP"),
    ]));
  }
  for (const { country, truth: t } of table) {
    if (t.domestic_production !== 0 || !(t.imports_tons > 0) || !(t.consumption_tons > t.imports_tons * LIMITS.balance)) continue;
    out.push(item(country, "mass_balance", country, "مصرف اعلام‌شده از واردات بیشتر است، در حالی که تولید داخلی ثبت نشده؛ یا واردات کم ثبت شده یا مصرف زیاد برآورد شده است.", t.consumption_tons / t.imports_tons, [
      member(`known|${country}|consumption`, "مصرف", t.consumption_tons, "تن", "پروفایل کشور"), member(`known|${country}|imports`, "واردات", t.imports_tons, "تن", "پروفایل کشور"),
    ]));
  }
  return out;
}

/** جهش مقدار: آخرین مقدار هر (کشور، سنجه، منبع) در برابر مقدار متفاوتِ قبلی همان، اگر در JUMP_DAYS روز اخیر ثبت شده باشد. */
export function jumpAlerts(claimRows, sourceKeyOf, now = new Date()) {
  const groups = new Map();
  for (const c of claimRows) {
    if (!JUMP_METRICS[c.metric] || num(c.value) === null) continue;
    const k = `${c.subject}|${c.metric}|${sourceKeyOf(c)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  const out = new Map(); // یک عدد گاهی با چند سنجه ثبت است (total_import_volume، imports_tons…)؛ برای هر کشور، عنوان و منبع فقط بزرگ‌ترین جهش
  for (const rows of groups.values()) {
    rows.sort((a, b) => String(a.recorded_from).localeCompare(String(b.recorded_from)));
    const last = rows[rows.length - 1];
    let i = rows.length - 2;
    while (i >= 0 && rows[i].value === last.value) i -= 1;
    if (i < 0) continue;
    const prev = rows[i], first = rows[i + 1]; // first = نخستین ثبت مقدار تازه (بازنویسی اعتماد، تاریخ را جلو نمی‌برد)
    if (first.recorded_from === prev.recorded_from || now - new Date(first.recorded_from) > JUMP_DAYS * 86400000) continue;
    const spread = prev.value > 0 && last.value > 0 ? Math.max(prev.value, last.value) / Math.min(prev.value, last.value) : Infinity;
    if (spread <= LIMITS.jump) continue;
    const mk = (c, tag) => member(`${tag}|${c.natural_key}`, JUMP_METRICS[c.metric], c.value, c.unit, sourceKeyOf(c), c.period);
    const key = `${last.subject}|${JUMP_METRICS[last.metric]}|${sourceKeyOf(last)}`;
    const a = item(key, "jump", last.subject, `${JUMP_METRICS[last.metric]} در داده‌ی تازه با مقدار قبلی همان منبع بسیار فرق دارد.`, Number.isFinite(spread) ? spread : 99, [mk(last, "new"), mk(prev, "old")], last.period);
    if (!out.has(key) || a.spread > out.get(key).spread) out.set(key, a);
  }
  return [...out.values()];
}

const yearOf = (p) => { const m = /20[12]\d/.exec(String(p ?? "").replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))); return m ? Number(m[0]) : null; };

/** رقم‌های ثبت‌شده برای مقایسه با متن گزارش. */
export function knownFigures() {
  const profiles = data("country_profiles.json", {}), tm = data("trade_map_2025.json", {}), pc = data("per_capita_consumption.json", {}).countries || [];
  const known = {};
  const add = (c, metric, value, year, source) => { if (num(value) > 0) ((known[c] ||= {})[metric] ||= []).push({ value, year, source }); };
  for (const r of loadCountryTable()) {
    const p = profiles[r.country];
    const y = yearOf(p.total_import_volume?.period);
    add(r.country, "imports_tons", r.truth.imports_tons, y, "پروفایل کشور");
    add(r.country, "imports_tons", p.total_import_volume?.value, y, "پروفایل کشور");
    add(r.country, "consumption_tons", r.truth.consumption_tons, y, "پروفایل کشور");
    add(r.country, "per_capita_kg", r.truth.per_capita_kg, null, "پروفایل کشور");
  }
  for (const [c, t] of Object.entries(tm)) if (String(t.imports_2025?.quantity_unit || "").toLowerCase() === "tons") add(c, "imports_tons", t.imports_2025.quantity, 2025, "Trade Map");
  for (const v of pc) add(v.country_fa, "per_capita_kg", v.kg_per_capita, null, "IndexBox");
  return known;
}

/** ناهمخوانی‌های یک گزارش HTML با داده‌ی پلتفرم. title برای تشخیص کشور گزارش. {figures, conflicts} */
export function scanReportHtml(html, { title = "", country = null, known = knownFigures() } = {}) {
  const countryNames = Object.keys(data("country_population.json", {}));
  const inTitle = countryNames.filter((n) => ` ${title} `.replace(/[^ء-یپچژگک]+/g, " ").includes(` ${n} `));
  const defaultCountry = country && countryNames.includes(country) ? country : inTitle.length === 1 ? inTitle[0] : null;
  const figures = extractFigures(htmlToText(html), { countryNames, defaultCountry });
  return { figures: figures.length, conflicts: compareFigures(figures, known).filter((c) => !c.report_also_agrees) };
}

export function reportAlerts() {
  const root = process.env.BRAIN_REPORTS_DIR || path.join(process.cwd(), "..", "reports");
  const list = readJson(path.join(/* turbopackIgnore: true */ root, "manifest.json"), []);
  const known = knownFigures();
  const out = [];
  for (const e of Array.isArray(list) ? list : []) {
    if (!/\.html?$/i.test(e.relative_path || "") || e.product !== "جوش شیرین") continue;
    let html;
    try { html = fs.readFileSync(/* turbopackIgnore: true */ path.join(/* turbopackIgnore: true */ root, e.relative_path), "utf-8"); } catch { continue; }
    for (const c of scanReportHtml(html, { title: e.title, country: e.country, known }).conflicts) {
      out.push(item(`${e.id}|${c.country}|${c.metric}|${c.year || ""}`, "report", c.country, `${c.label} در گزارش «${e.title}» با رقم ثبت‌شده‌ی پلتفرم نمی‌خواند. متن: «${c.quote}»`, c.spread, [
        member(`report|${e.id}|${c.metric}|${c.year || ""}`, c.label, c.value, c.unit, `گزارش ${e.title}`, c.year && String(c.year)), member(`known|${c.country}|${c.metric}`, c.label, c.known_value, c.unit, c.known_source, c.known_year && String(c.known_year)),
      ], c.year && String(c.year)));
    }
  }
  return out;
}

export function domainAlerts({ claimRows, sourceKeyOf, now }) {
  return [...tableAlerts(), ...jumpAlerts(claimRows, sourceKeyOf, now), ...reportAlerts()];
}
