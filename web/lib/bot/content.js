import crypto from "crypto";
import fs from "fs";
import path from "path";
import {
  getCompetitors, getCountryImportBreakdown, getCountryPopulation, getCountryProfile, getFlatPriceRecords, getNewsAnalysis,
  getReportsDir, getReportsManifest, getTradeMapForCountry,
} from "../data";
import { getBrainBriefing, getBrainScores } from "../brain";
import { formatPrice, latestPricePerSource, priceCountryFa, priceTypeFa, productFa } from "../priceFormat";
import { gregorianFa, jalaliFa, sourceDateFa } from "../dateFormat";

// محتوای ربات و مینی‌اپ؛ همه از داده‌ی عمومی پلتفرم. داده‌ی فروش، هزینه، مشتری و گزارش‌های محرمانه اینجا خوانده نمی‌شود.

export const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const faNum = (n, d = 0) => (typeof n === "number" && Number.isFinite(n) ? n.toLocaleString("fa-IR", { maximumFractionDigits: d }) : "—");
const IMPACT = { opportunity: { icon: "🟢", fa: "فرصت" }, threat: { icon: "🔴", fa: "تهدید" }, neutral: { icon: "⚪️", fa: "خنثی" } };
export const impactOf = (n) => IMPACT[n.impact] || IMPACT.neutral;
const isoDaysAgo = (now, days) => new Date(now.getTime() - days * 86400000).toISOString().slice(0, 10);

// ---------------------------------------------------------------- قیمت‌ها
/** آخرین قیمت هر سری با قیمت حدود ۳۰ روز پیش همان سری. */
export function prices({ product = null, now = new Date() } = {}) {
  const rows = getFlatPriceRecords().filter((r) => typeof r.value === "number" && (!product || r.product === product));
  const keyOf = (r) => [r.product, r.country_or_region, r.price_type, r.source_name].join("|");
  const cutoff = isoDaysAgo(now, 30);
  const before = new Map();
  for (const r of rows) {
    const cur = before.get(keyOf(r));
    if (r.batch_date <= cutoff && (!cur || r.batch_date > cur.batch_date)) before.set(keyOf(r), r);
  }
  return latestPricePerSource(rows).filter((r) => r.batch_date >= isoDaysAgo(now, 60)).map((r) => {
    const old = before.get(keyOf(r));
    const change = old && old.currency === r.currency && old.value > 0 ? Math.round((r.value / old.value - 1) * 1000) / 10 : null;
    return {
      product: r.product, product_fa: productFa(r.product), country: priceCountryFa(r.country_or_region), type: priceTypeFa(r.price_type), value: r.value, currency: r.currency,
      text: formatPrice(r), change, source: r.source_name || "", source_date: sourceDateFa(r.source_reported_date),
    };
  });
}

const KEY = [["چین", "FOB"], ["ترکیه", "FOB"], ["هند", "CIF"], ["برزیل", "CIF"]];
export function keyPrices(now) {
  const all = prices({ product: "sodium bicarbonate", now });
  return KEY.map(([c, t]) => all.find((p) => p.country === c && p.type === t && p.currency === "USD")).filter(Boolean);
}
export const changeText = (c) => (c === null ? "" : c === 0 ? "بدون تغییر" : `${faNum(Math.abs(c), 1)}٪ ${c > 0 ? "افزایش ▲" : "کاهش ▼"}`);

// ---------------------------------------------------------------- اخبار
export const newsKey = (n) => crypto.createHash("sha1").update(`${n.date}|${n.headline_fa}`).digest("hex").slice(0, 12);
export function news({ days = 7, now = new Date() } = {}) {
  const from = isoDaysAgo(now, days);
  const rank = (n) => (n.impact === "neutral" || !n.impact ? 1 : 0);
  return getNewsAnalysis().filter((n) => n.date >= from && n.headline_fa).sort((a, b) => rank(a) - rank(b) || (a.date < b.date ? 1 : -1));
}
export const newsView = (n) => ({
  key: newsKey(n), date: gregorianFa(n.date, { short: true }), topic: n.topic || "", title: n.headline_fa, text: n.analysis_fa || "", facts: n.key_facts || [], impact: n.impact || "neutral",
  impact_fa: impactOf(n).fa, sources: (n.sources || []).filter((s) => /^https?:\/\//.test(s.url || "")).map((s) => ({ name: s.name || "منبع", url: s.url })),
});

/** خلاصه‌ی «توصیه‌ی هفته»ی مغز؛ فقط اگر تازه باشد. */
export function weekHeadline(now = new Date()) {
  const b = getBrainBriefing();
  const at = Date.parse(b?.generated_at || "");
  return b?.headline && now.getTime() - at < 12 * 86400000 ? { headline: b.headline, summary: b.summary || "", date: jalaliFa(b.generated_at) } : null;
}

// ---------------------------------------------------------------- کشورها و رقبا
export const markets = () => (getBrainScores()?.countries || []).map((c) => ({ country: c.country, score: c.score, tier: c.tier }));

export function countryView(country) {
  const profile = getCountryProfile(country);
  const trade = getTradeMapForCountry(country);
  if (!profile && !trade) return null;
  const pop = getCountryPopulation(country);
  const rt = profile?.real_trade_stats || {};
  const ss = profile?.supply_stats || {};
  const imp = trade?.imports_2025;
  const tons = rt.imports_tons ?? profile?.report_import_breakdown?.total_tons ?? profile?.total_import_volume?.value ?? (imp?.quantity_unit === "Tons" ? imp.quantity : null);
  const mid = rt.apparent_consumption_min_tons != null && rt.apparent_consumption_max_tons != null ? (rt.apparent_consumption_min_tons + rt.apparent_consumption_max_tons) / 2 : null;
  const consumption = ss.apparent_consumption_tons ?? mid;
  const perCapita = ss.per_capita_kg ?? (consumption && pop?.population ? (consumption * 1000) / pop.population : null);
  const rank = markets().findIndex((m) => m.country === country);
  const stats = [
    tons != null && { label: rt.imports_period ? `واردات ${rt.imports_period}` : "واردات سالانه", value: faNum(tons), unit: "تن" },
    rt.imports_estimate && { label: `واردات ${rt.imports_estimate.period} (برآورد)`, value: faNum(rt.imports_estimate.tons), unit: "تن" },
    consumption != null && { label: "مصرف سالانه", value: faNum(consumption), unit: "تن" },
    perCapita != null && { label: "مصرف سرانه", value: faNum(perCapita * 1000), unit: "گرم" },
    imp?.unit_value_usd != null && { label: "ارزش واحد واردات", value: faNum(imp.unit_value_usd), unit: "دلار/تن" },
    pop?.population != null && { label: "جمعیت", value: faNum(pop.population / 1e6, 1), unit: "میلیون" },
  ].filter(Boolean);
  const bd = getCountryImportBreakdown(country);
  const useTons = (bd?.suppliers || []).every((s) => s.tons != null);
  const total = (bd?.suppliers || []).reduce((a, s) => a + ((useTons ? s.tons : s.value_usd_k) || 0), 0);
  const suppliers = (bd?.suppliers || [])
    .map((s) => ({ country: s.country, share: total ? Math.round((((useTons ? s.tons : s.value_usd_k) || 0) / total) * 1000) / 10 : null }))
    .filter((s) => s.share > 0).sort((a, b) => b.share - a.share).slice(0, 5);
  return {
    country, rank: rank >= 0 ? rank + 1 : null, score: rank >= 0 ? markets()[rank].score : null, stats, suppliers, suppliers_basis: useTons ? "حجم" : "ارزش", suppliers_year: bd?.year ? String(bd.year).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]) : "",
    tariff: profile?.tariff_note || "", reports: reports().filter((r) => r.country === country),
  };
}

export const competitors = () => Object.values(getCompetitors()).filter((c) => c?.id && c?.name).map((c) => ({ id: c.id, name: c.name, note: c.rank_note || "" }));
export function competitorView(id) {
  const c = Object.values(getCompetitors()).find((x) => x?.id === id);
  if (!c) return null;
  return {
    id, name: c.name, note: c.rank_note || "", summary: c.summary || "", stats: (c.headline_stats || []).map((s) => ({ label: s.label, value: s.value, unit: s.unit || "" })),
    takeaways: (c.strategic_takeaways || []).filter((t) => typeof t === "string"), producers: (c.producers || []).map((p) => p.name).filter(Boolean), reports: reports().filter((r) => r.country === c.name),
  };
}

// ---------------------------------------------------------------- گزارش‌های آرشیو (فقط مانیفست عمومی، نه گزارش‌های محرمانه)
export const reportKey = (id) => crypto.createHash("sha1").update(String(id)).digest("hex").slice(0, 12);
export const reports = () => getReportsManifest()
  .map((r) => ({ key: reportKey(r.id), title: r.title, country: r.country, kind: r.report_type === "summary" ? "خلاصه" : "کامل", date: jalaliFa(r.uploaded_at), at: r.uploaded_at || "" }))
  .sort((a, b) => (a.at < b.at ? 1 : -1));

const TYPES = { ".pdf": "application/pdf", ".doc": "application/msword", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".html": "text/html" };
const IMG = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".gif": "image/gif" };

/** فایل گزارش برای ارسال در گفت‌وگو: Word اگر هست، وگرنه فایل اصلی. تصویرهای سایت داخل HTML جاسازی می‌شود تا روی گوشی دیده شود. */
export function reportFile(key) {
  const r = getReportsManifest().find((x) => reportKey(x.id) === key);
  if (!r) return null;
  const dir = path.resolve(getReportsDir());
  const file = path.resolve(dir, r.docx_relative_path || r.relative_path);
  if (!file.startsWith(dir + path.sep) || !fs.existsSync(file)) return null;
  const ext = path.extname(file).toLowerCase();
  let buffer = fs.readFileSync(file);
  if (ext === ".html") {
    const pub = path.resolve(process.cwd(), "public");
    buffer = Buffer.from(buffer.toString("utf-8").replace(/src="(\/report-(?:images|assets)\/[^"]+)"/g, (all, src) => {
      const p = path.resolve(pub, `.${decodeURIComponent(src)}`);
      const type = IMG[path.extname(p).toLowerCase()];
      return type && p.startsWith(pub + path.sep) && fs.existsSync(p) ? `src="data:${type};base64,${fs.readFileSync(p).toString("base64")}"` : all;
    }));
  }
  return { title: r.title, filename: `${String(r.title).replace(/[\\/:*?"<>|\n]/g, " ").slice(0, 80).trim()}${ext}`, type: TYPES[ext] || "application/octet-stream", buffer };
}

// ---------------------------------------------------------------- متن پیام‌ها (HTML تلگرام، سقف ۴۰۹۶ نویسه)
const priceLine = (p) => `▫️ ${esc(p.country)} (${esc(p.type)}): <b>${esc(p.text)}</b>${p.change ? ` — ${changeText(p.change)}` : ""}`;

export function pricesText(now) {
  const block = (product, title) => {
    const list = prices({ product, now }).filter((p) => p.currency === "USD").slice(0, 12);
    return list.length ? `<b>${title}</b>\n${list.map((p) => `${priceLine(p)}\n    <i>${esc(p.source)}${p.source_date ? `، ${esc(p.source_date)}` : ""}</i>`).join("\n")}` : "";
  };
  return ["💲 <b>آخرین قیمت‌ها</b>", block("sodium bicarbonate", "جوش شیرین"), block("soda ash", "سود اش"), "درصدها نسبت به حدود یک ماه پیش است. قیمت FOB و CIF با هم مقایسه‌ی مستقیم نمی‌شوند."].filter(Boolean).join("\n\n");
}

export function newsText({ days = 7, limit = 6, now } = {}) {
  const list = news({ days, now }).slice(0, limit);
  if (!list.length) return "📰 در این بازه خبر تازه‌ای ثبت نشده است.";
  return `📰 <b>اخبار مهم هفته</b>\n\n${list.map((n) => `${impactOf(n).icon} <b>${esc(n.headline_fa)}</b>\n<i>${gregorianFa(n.date, { short: true })} · ${impactOf(n).fa}</i>`).join("\n\n")}`;
}

export function countryText(country) {
  const v = countryView(country);
  if (!v) return null;
  return [
    `🌍 <b>${esc(v.country)}</b>${v.rank ? `\nرتبه‌ی ${faNum(v.rank)} در اولویت صادرات (امتیاز ${faNum(v.score, 1)} از ۱۰۰)` : ""}`,
    v.stats.map((s) => `▫️ ${s.label}: <b>${s.value}</b> ${s.unit}`).join("\n"),
    v.suppliers.length ? `<b>تأمین‌کنندگان اصلی</b> (سهم از ${v.suppliers_basis}، ${v.suppliers_year})\n${v.suppliers.map((s) => `▫️ ${esc(s.country)}: ${faNum(s.share, 1)}٪`).join("\n")}` : "",
    v.tariff ? `<b>تعرفه:</b> ${esc(v.tariff.slice(0, 500))}` : "",
  ].filter(Boolean).join("\n\n");
}

export function competitorText(id) {
  const v = competitorView(id);
  if (!v) return null;
  return [`🏭 <b>${esc(v.name)}</b>\n${esc(v.note)}`, esc(v.summary.slice(0, 1200)), v.stats.map((s) => `▫️ ${esc(s.label)}: <b>${esc(s.value)}</b> ${esc(s.unit)}`).join("\n"), v.producers.length ? `<b>تولیدکنندگان:</b> ${esc(v.producers.slice(0, 8).join("، "))}` : ""].filter(Boolean).join("\n\n").slice(0, 3900);
}

export function weeklyText(now = new Date()) {
  const h = weekHeadline(now);
  const kp = keyPrices(now);
  const items = news({ days: 7, now }).slice(0, 5);
  return [
    `🗞 <b>خبرنامه‌ی هفتگی بازار جوش شیرین</b>\nسپهران شیمی · ${jalaliFa(now)}`,
    h ? `📌 ${esc(h.headline)}` : "",
    kp.length ? `💲 <b>قیمت جوش شیرین</b>\n${kp.map(priceLine).join("\n")}` : "",
    items.length ? `📰 <b>خبرهای مهم هفته</b>\n${items.map((n) => `${impactOf(n).icon} ${esc(n.headline_fa)}`).join("\n")}` : "📰 این هفته خبر تازه‌ای ثبت نشد.",
    "🟢 فرصت   🔴 تهدید   ⚪️ خنثی",
  ].filter(Boolean).join("\n\n");
}

/** خبرهای مهم دو روز اخیر که هنوز فرستاده نشده‌اند (خبر خنثی فرستاده نمی‌شود). */
export const dailyItems = (sent, now = new Date()) => news({ days: 1, now }).filter((n) => ["opportunity", "threat"].includes(n.impact) && !sent.includes(newsKey(n))).slice(0, 4);
export const dailyText = (items, now = new Date()) => `⚡️ <b>خبر مهم امروز</b> · ${jalaliFa(now)}\n\n${items.map((n) => `${impactOf(n).icon} <b>${esc(n.headline_fa)}</b>\n${esc((n.analysis_fa || "").slice(0, 450))}`).join("\n\n")}`;

/** PDF خبرنامه که گیت‌هاب جمعه و شنبه می‌سازد؛ فقط اگر تازه باشد. */
export function weeklyPdf(now = new Date()) {
  const dir = path.join(process.cwd(), "..", "data", "newsletter");
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, "weekly.json"), "utf-8"));
    if (meta.date < isoDaysAgo(now, 7)) return null;
    return { buffer: fs.readFileSync(path.join(dir, "weekly.pdf")), filename: `خبرنامه هفتگی ${jalaliFa(meta.date)}.pdf`, type: "application/pdf", date: meta.date };
  } catch { return null; }
}
