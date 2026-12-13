import fs from "fs";
import path from "path";
import { getCompetitorForCountry, getCountryImportBreakdown, getCountryProfile, getMarketAnalysis, getIranExportToCountry, getIranExports, getTradeMap, getTradeMapForCountry } from "./data";
import { readEffectiveSnapshots } from "./salesContractsStore";
import { daysBetween } from "./salesFormat";
import { adjustMarketByCustoms, buildCountryDetail, buildCountryTable, marketOf } from "./salesCountry";

// بارگذاری داده برای بررسی عملکرد صادرات به کشورها: ردیف‌های فروش + بازار هر کشور از پروفایل/Trade Map.

function profileCountries() {
  try {
    return Object.keys(JSON.parse(fs.readFileSync(path.join(process.cwd(), "..", "data", "country_profiles.json"), "utf-8")));
  } catch {
    return [];
  }
}

export function loadSalesBase() {
  const snaps = readEffectiveSnapshots();
  const latest = snaps[snaps.length - 1];
  if (!latest) return null;
  const firm = latest.rows.filter((r) => r.stage === "firm");
  const dates = firm.map((r) => r.date).filter(Boolean).sort();
  const windowMonths = dates.length ? Math.max(1, Math.round((daysBetween(dates[0], latest.as_of) / 30.44) * 10) / 10) : 0;
  return { asOf: latest.as_of, firm, windowMonths };
}

// بازار + تأمین‌کنندگان یک کشور، با اصلاح بر پایه‌ی صادرات گمرک ایران (سالانه‌شده؛ ۱۰ ماه ← ×۱۲/۱۰)
export const marketBundle = (country) => {
  const br = getCountryImportBreakdown(country);
  const suppliers = (br?.suppliers || []).map((s) => ({
    name: s.country, tons: s.tons ?? null, share_pct: s.share_pct ?? null,
    unit_value: s.tons && s.value_usd_k != null ? Math.round((s.value_usd_k * 1000) / s.tons) : null,
  }));
  const tons = (br?.suppliers || []).reduce((sum, x) => sum + (Number(x.tons) || 0), 0);
  // برای روسیه و مانند آن، گزارش در competitors.json است نه country_profiles.json
  const comp = getCompetitorForCountry(country);
  const profile = { ...(comp ? { real_trade_stats: comp.real_trade_stats, report_import_breakdown: comp.report_import_breakdown } : {}), ...(getCountryProfile(country) || {}) };
  const c = iranCustoms(country);
  const annual = c?.tons_10m != null ? Math.round((c.tons_10m * 12) / 10) : null;
  return { ...adjustMarketByCustoms(marketOf(profile, getTradeMapForCountry(country), tons || null), suppliers, annual), br };
};
const marketFor = (country) => marketBundle(country).market;

export function countryTable() {
  const base = loadSalesBase();
  if (!base) return { empty: true, table: [] };
  const names = [...new Set([...base.firm.map((r) => r.country), ...profileCountries()])].filter(Boolean);
  return { empty: false, as_of: base.asOf, window_months: base.windowMonths, table: buildCountryTable(base.firm, base.asOf, base.windowMonths, names, marketFor) };
}

// رقبای اصلی صادراتی محصول (ارزش واحد صادراتی ۲۰۲۵ ITC؛ FOB). فقط رقبای تعریف‌شده‌ی پلتفرم، نه همه‌ی صادرکنندگان بزرگ (که بسته‌بندی خرده‌فروشی و گرید دارویی قیمت میانه را بالا می‌برند).
const MAIN_COMPETITORS = ["ترکیه", "چین", "روسیه", "هند"];
function mainCompetitors() {
  const tm = getTradeMap();
  const out = [];
  for (const name of MAIN_COMPETITORS) {
    const e = tm[name]?.exports_2025;
    if (e?.unit_value_usd != null) out.push({ name, unit_value: e.unit_value_usd, tons: e.quantity ?? null, src: "export" });
  }
  return out;
}

/** مبنای قیمت رقبا: تأمین‌کنندگان خودِ این بازار (ارزش واحد ثبت‌شده‌ی واردات) اگر ≥۳ مورد؛ وگرنه رقبای اصلی. */
function competitorsFor(suppliers) {
  const own = suppliers.filter((s) => s.unit_value != null && s.name !== "ایران").map((s) => ({ name: s.name, unit_value: s.unit_value, tons: s.tons, src: "market" }));
  if (own.length >= 3) return own;
  const seen = new Set(own.map((c) => c.name));
  return [...own, ...mainCompetitors().filter((c) => !seen.has(c.name))];
}

// دوره‌ی آمار گمرک ایران (iran_exports.json): سال شمسی آخرین ردیف annual_totals و تعداد ماه‌های پوشش‌داده‌شده.
// آغاز سال شمسی ≈ ۲۱ مارس سال (شمسی+۶۲۱)؛ پایان = آغاز + ماه‌ها (تقریبی، برای تشخیص هم‌پوشانی دوره‌ها کافی است).
function customsPeriod() {
  const last = (getIranExports()?.annual_totals || []).slice(-1)[0];
  const y = Number(last?.year_fa);
  if (!Number.isFinite(y) || !last?.months_covered) return null;
  const from = new Date(Date.UTC(y + 621, 2, 21));
  const to = new Date(from.getTime() + last.months_covered * 30.44 * 86400000);
  const iso = (d) => d.toISOString().slice(0, 10);
  return { from: iso(from), to: iso(to), label: `${y} (${last.months_covered} ماه اول)` };
}

function iranCustoms(country) {
  const d = getIranExportToCountry(country);
  return d ? { tons_10m: d.tons ?? null, unit_price: d.unit_price_usd_per_ton ?? null, value_usd: d.value_usd ?? null, period: customsPeriod() } : null;
}

export function countryDetail(country) {
  const base = loadSalesBase();
  if (!base) return null;
  const { market, suppliers, br } = marketBundle(country);
  const d = buildCountryDetail(base.firm, base.asOf, country, { windowMonths: base.windowMonths, market, suppliers, competitors: competitorsFor(suppliers), rivalGlobal: Object.fromEntries(mainCompetitors().map((c) => [c.name, c.unit_value])), customs: iranCustoms(country) });
  const profile = getCountryProfile(country);
  // پتانسیل قابل‌جذب برای ایران (تحلیل جامع بازار صادرات) در برابر فروش سالانه‌شده‌ی ما؛ پتانسیل سطح بازار است، نه هدف فروش ما.
  const ma = getMarketAnalysis(country);
  const ours = d.annualized_tons ?? null;
  const potential = ma ? {
    iran_potential_t: ma.iran_potential_t ?? null, iran_flow_t: ma.iran_flow_t ?? null, status: ma.status, blocked_reason: ma.blocked_reason || null,
    access: ma.access || null, supplier_hhi: ma.supplier_hhi ?? null, group: ma.group || null, strategy: ma.strategy || null,
    our_share_of_potential_pct: ours != null && ma.iran_potential_t ? Math.round((ours / ma.iran_potential_t) * 1000) / 10 : null,
    gap_t: ours != null && ma.iran_potential_t != null ? Math.round(ma.iran_potential_t - ours) : null,
  } : null;
  return { ...d, potential, as_of: base.asOf, window_months: base.windowMonths, breakdown_year: br?.year ?? null, port: profile?.port?.name || null, report_note: profile?.supply_stats?.note || null };
}
