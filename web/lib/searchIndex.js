import fs from "fs";
import path from "path";
import {
  getCompanies, getExhibitions, getExhibitionReport, getNewsAnalysis, getCompetitors,
  getReportsManifest, getFlatPriceRecords, getTurkeyWatchLog, getChinaWatchLog, getTransitEntries,
} from "./data";
import { htmlToText } from "./htmlText";
import { normalizeFa } from "./normalizeFa";

const ROOT = path.join(process.cwd(), "..");
const REPORTS_DIR = path.join(ROOT, "reports");

function readJsonSafe(p, fallback) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf-8"));
  } catch {
    return fallback;
  }
}

/** متن کامل گزارش‌های HTML (گزارش‌های جامع؛ JSON آن‌ها فقط نشانی فایل است). */
function reportHtmlText(entry) {
  try {
    return htmlToText(fs.readFileSync(path.join(REPORTS_DIR, entry.relative_path), "utf-8"));
  } catch {
    return "";
  }
}

/** متن قابل جست‌وجو را از یک گزارش parse‌شده بیرون می‌کشد. */
function reportToText(parsed) {
  const parts = [];
  if (parsed.report_type === "summary") {
    for (const s of parsed.key_stats || []) parts.push(`${s.label}: ${s.value} ${s.unit}`);
    for (const s of parsed.sections || []) parts.push(`${s.heading || ""}\n${s.body || ""}`);
    for (const c of parsed.charts || []) parts.push(c.title || "");
  } else {
    for (const b of parsed.blocks || []) {
      if (b.type === "table") {
        parts.push((b.headers || []).join(" | "));
        for (const row of b.rows || []) parts.push(row.join(" | "));
      } else if (b.text) {
        parts.push(b.text);
      }
    }
  }
  return parts.join("\n");
}

/**
 * ایندکس یکپارچه‌ی همه‌ی محتوای سایت.
 * هر آیتم: { id, type, typeLabel, title, subtitle, body, url }
 */
export function buildSearchIndex() {
  const items = [];

  // --- گزارش‌ها ---
  for (const entry of getReportsManifest()) {
    if (!entry.parsed_path) continue;
    const parsed = readJsonSafe(path.join(REPORTS_DIR, entry.parsed_path), null);
    if (!parsed) continue;
    items.push({
      id: `report:${entry.id}`,
      type: "report",
      typeLabel: entry.report_type === "summary" ? "گزارش هوشمند" : "گزارش مفصل",
      title: entry.title,
      subtitle: `${entry.country} · ${entry.product}`,
      body: parsed.format === "html" ? reportHtmlText(entry) : reportToText(parsed),
      url: `/reports/${entry.id}`,
    });
  }

  // --- دانش مرجع و برآورد مصرف (پاسخ‌دهنده‌ی پشتیبان خلاصه‌ی جامع مغز را نمی‌بیند؛ از اینجا به آن می‌رسد) ---
  const brainDir = path.join(ROOT, "data", "brain");
  const knowledge = readJsonSafe(path.join(brainDir, "reference_knowledge.json"), {});
  for (const t of knowledge.topics || []) {
    items.push({
      id: `knowledge:${t.id}`,
      type: "report",
      typeLabel: "دانش مرجع",
      title: `یافته‌های اصلی: ${t.title}`,
      subtitle: "از گزارش جامع",
      body: t.facts.join("\n"),
      url: `/reports/${t.report}`,
    });
  }
  const queue = readJsonSafe(path.join(brainDir, "research_queue.json"), null);
  if (queue?.countries?.length) {
    items.push({
      id: "research-queue",
      type: "report",
      typeLabel: "اولویت تحقیق",
      title: "اولویت تحقیق کشورهای پژوهش‌نشده: گزارش بعدی برای کدام کشور؟",
      subtitle: "رتبه‌بندی با فرمول شفاف؛ نه توصیه‌ی فروش",
      body: queue.countries.slice(0, 15).map((r) => `${r.rank}. ${r.country}: امتیاز ${r.score} (بازه‌ی رتبه ${r.rank_lo} تا ${r.rank_hi})، واردات ${r.import_tons ?? "—"} تن، فاصله‌ی هوایی ${r.distance_km ?? "—"} کیلومتر، تعرفه ${r.avg_tariff_pct ?? "—"}٪`).join("\n"),
      url: "/countries/priorities",
    });
  }
  const model = readJsonSafe(path.join(brainDir, "consumption_model.json"), null);
  const reported = new Set((model?.points || []).filter((p) => p.basis === "report").map((p) => p.country));
  const n = (x) => x.toLocaleString("en-US");
  for (const [country, e] of Object.entries(model?.estimates || {})) {
    if (reported.has(country)) continue; // رقم گزارش مقدم است
    items.push({
      id: `estimate:${country}`,
      type: "report",
      typeLabel: "برآورد مصرف",
      title: `برآورد مصرف سالانه‌ی جوش شیرین ${country}`,
      subtitle: "برآورد از GDP سرانه، نه آمار",
      body: `مصرف سالانه‌ی ${country} حدود ${n(e.tons)} تن برآورد می‌شود (بازه‌ی ۸۰٪: ${n(e.lo)} تا ${n(e.hi)} تن؛ سرانه حدود ${e.kg} کیلوگرم). این حدس مدل GDP است؛ خطای میانه‌ی مدل ${model.error.model_median_pct}٪ روی ${model.error.n} کشور پژوهش‌شده است و باید با همین بازه و با عنوان «برآورد» گفته شود.`,
      url: `/countries/${encodeURIComponent(country)}`,
    });
  }

  // --- شرکت‌ها ---
  for (const c of getCompanies()) {
    items.push({
      id: `company:${c.id}`,
      type: "company",
      typeLabel: "شرکت",
      title: c.english_name,
      subtitle: [c.country, c.industry].filter(Boolean).join(" · "),
      body: [c.arabic_name, c.industry, c.target_grade, c.purchasing_potential,
             c.address, c.action_plan, c.email, c.website].filter(Boolean).join(" \n"),
      url: `/companies`,
    });
  }

  // --- نمایشگاه‌ها ---
  for (const e of getExhibitions()) {
    const report = getExhibitionReport(e.id);
    const reportParts =
      report && report.data_availability !== "none"
        ? [
            (report.industries_present || []).join("، "),
            report.past_editions_summary,
            report.exhibitor_notes,
          ]
        : [];
    items.push({
      id: `exhibition:${e.id}`,
      type: "exhibition",
      typeLabel: "نمایشگاه",
      title: e.name,
      subtitle: [e.country, e.date].filter(Boolean).join(" · "),
      body: [e.location, e.organizer, e.focus, e.target_grade, ...reportParts]
        .filter(Boolean)
        .join(" \n"),
      url: `/exhibitions/${e.id}`,
    });
  }

  // --- اخبار تحلیلی ---
  getNewsAnalysis().forEach((n, i) => {
    items.push({
      id: `news:${n.generated_at || i}`,
      type: "news",
      typeLabel: "خبر تحلیلی",
      title: n.headline_fa || "یادداشت تحلیلی",
      subtitle: `${n.date} · ${(n.sources || []).map((s) => s.name).join("، ")}`,
      body: n.analysis_fa || "",
      url: `/news`,
    });
  });

  // --- رقبا ---
  for (const c of Object.values(getCompetitors())) {
    const parts = [c.summary, c.rank_note];
    for (const p of c.producers || []) {
      parts.push(`${p.name} (${p.name_en}) — ${p.owner} — ${p.tech} — ظرفیت ${p.bicarb_capacity} — ${p.location}. ${p.notes || ""}`);
    }
    for (const cp of c.competitive_position || []) {
      parts.push(`${cp.vs}: ${(cp.points || []).join(" ")}`);
    }
    parts.push(...(c.strategic_takeaways || []));
    if (c.iraq_case) parts.push(`${c.iraq_case.title}: ${c.iraq_case.body}`);
    if (c.cost_structure) {
      parts.push(c.cost_structure.synthetic_estimate || "");
      for (const r of c.cost_structure.rows || []) {
        parts.push(`${r.metric}: ۲۰۲۳=${r.y2023} ۲۰۲۴=${r.y2024} ۲۰۲۵=${r.y2025}`);
      }
    }
    for (const d of c.export_destinations_2024 || []) {
      parts.push(`صادرات به ${d.country}: ${d.value_musd} میلیون دلار، ${d.volume_t} تن. ${d.note}`);
    }
    for (const t of c.fob_price_trend || []) parts.push(`${t.period}: ${t.range} — ${t.note}`);
    for (const f of (c.freight_rates?.rows) || []) {
      parts.push(`کرایه ${f.origin} تا ${f.dest}: ${f.truck_usd} (${f.per_ton_usd} هر تن)`);
    }
    items.push({
      id: `competitor:${c.id}`,
      type: "competitor",
      typeLabel: "تحلیل رقیب",
      title: `تحلیل رقیب: ${c.name}`,
      subtitle: c.rank_note,
      body: parts.filter(Boolean).join("\n"),
      url: `/competitors/${c.id}`,
    });
  }

  // --- رصد روزانه‌ی ترکیه ---
  getTurkeyWatchLog().slice(0, 30).forEach((w) => {
    const parts = [w.market_note];
    for (const u of w.company_updates || []) parts.push(`${u.company}: ${u.headline} — ${u.summary}`);
    for (const u of w.logistics_updates || []) parts.push(`${u.headline} — ${u.summary}`);
    items.push({
      id: `turkeywatch:${w.generated_at}`,
      type: "turkeywatch",
      typeLabel: "رصد ترکیه",
      title: w.headline_fa || "رصد روزانه‌ی ترکیه",
      subtitle: w.date,
      body: parts.filter(Boolean).join("\n"),
      url: `/competitors/turkey`,
    });
  });

  // --- رصد روزانه‌ی چین ---
  getChinaWatchLog().slice(0, 30).forEach((w) => {
    const parts = [w.market_note];
    for (const u of w.company_updates || []) parts.push(`${u.company}: ${u.headline} — ${u.summary}`);
    for (const u of w.logistics_updates || []) parts.push(`${u.headline} — ${u.summary}`);
    items.push({
      id: `chinawatch:${w.generated_at}`,
      type: "chinawatch",
      typeLabel: "رصد چین",
      title: w.headline_fa || "رصد روزانه‌ی چین",
      subtitle: w.date,
      body: parts.filter(Boolean).join("\n"),
      url: `/competitors/china`,
    });
  });

  // --- قیمت‌ها (فقط جدیدترین رکورد هر ترکیب، تا ایندکس از تکرار پر نشه) ---
  const seen = new Set();
  for (const p of [...getFlatPriceRecords()].reverse()) {
    if (p.value == null) continue;
    const key = `${p.product}|${p.country_or_region}|${p.price_type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      id: `price:${key}`,
      type: "price",
      typeLabel: "قیمت",
      title: `${p.product} — ${p.country_or_region} (${p.price_type})`,
      subtitle: `${p.value} ${p.currency}/${p.unit} · ${p.source_reported_date || ""}`,
      body: [p.note, p.source_name].filter(Boolean).join(" \n"),
      url: `/`,
    });
  }

  // --- ترانزیت/باربری ---
  getTransitEntries().forEach((e, i) => {
    items.push({
      id: `transit:${i}`,
      type: "transit",
      typeLabel: "ترانزیت/باربری",
      title: `${e.origin} ← ${e.destination}`,
      subtitle: [e.cargo_type, e.vehicle_type, e.batch_date].filter(Boolean).join(" · "),
      body: [e.note, e.source_channel_name].filter(Boolean).join(" \n"),
      url: `/transit`,
    });
  });

  return items.map((it) => ({
    ...it,
    _norm: normalizeFa(`${it.title} ${it.subtitle} ${it.body}`),
  }));
}

// داده فقط با دیپلوی تازه یا اصلاح ایمیل‌های برگشتی عوض می‌شود؛ ساخت دوباره‌ی نمایه برای هر حرف تایپ‌شده لازم نیست.
const INDEX_TTL_MS = 5 * 60 * 1000;
let cached = null;

export function getSearchIndex() {
  if (!cached || Date.now() - cached.at > INDEX_TTL_MS) cached = { at: Date.now(), items: buildSearchIndex() };
  return cached.items;
}

/** تکه‌ای از متن دور نخستین واژه‌ی پیداشده. */
export function searchSnippet(body, query, len = 240) {
  if (!body) return "";
  const norm = normalizeFa(body);
  const found = normalizeFa(query).split(" ").filter((t) => t.length > 1).map((t) => norm.indexOf(t)).filter((i) => i >= 0);
  // نرمال‌سازی طول متن را کمی کم می‌کند؛ جای تقریبی را به متن اصلی نگاشت می‌کنیم.
  const at = found.length ? Math.round((Math.min(...found) / norm.length) * body.length) : 0;
  const start = Math.max(0, at - 60);
  return (start > 0 ? "…" : "") + body.slice(start, start + len) + (body.length > start + len ? "…" : "");
}

/** مرتبط‌ترین بخش یک متن بلند: پنجره‌ای که بیشترین واژه‌های متفاوتِ پرسش را دارد (متن کوتاه کامل برمی‌گردد). */
export function relevantPassage(body, query, len = 1800) {
  if (!body || body.length <= len) return body || "";
  const terms = [...new Set(normalizeFa(query).split(" ").filter((t) => t.length > 2))];
  const step = Math.round(len / 3);
  let best = { score: 0, at: 0 };
  for (let at = 0; at < body.length; at += step) {
    const w = normalizeFa(body.slice(at, at + len));
    let score = 0;
    for (const t of terms) { const n = w.split(t).length - 1; if (n) score += 3 + Math.min(n, 4); }
    if (score > best.score) best = { score, at };
  }
  return (best.at > 0 ? "…" : "") + body.slice(best.at, best.at + len);
}

/** امتیازدهی ساده‌ی کلیدواژه‌ای — بدون نیاز به API. */
export function scoreItem(item, normalizedQuery) {
  if (!normalizedQuery) return 0;
  const tokens = normalizedQuery.split(" ").filter((t) => t.length > 1);
  if (tokens.length === 0) return 0;

  let score = 0;
  const titleNorm = normalizeFa(item.title);

  // عبارت کامل، بالاترین وزن
  if (item._norm.includes(normalizedQuery)) score += 30;
  if (titleNorm.includes(normalizedQuery)) score += 40;

  for (const t of tokens) {
    if (titleNorm.includes(t)) score += 8;
    const matches = item._norm.split(t).length - 1;
    score += Math.min(matches, 5) * 2;
  }
  return score;
}

export function searchIndex(items, query, limit = 40) {
  const q = normalizeFa(query);
  if (!q) return [];
  return items
    .map((it) => ({ item: it, score: scoreItem(it, q) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((r) => r.item);
}

const STOP = new Set(normalizeFa("را که از در به با برای این آن است هست بود شد می و یا هم تا بر چه چقدر چند چگونه چطور کدام کجا آیا ما شما من خود روی هر یک باید کنیم کنم کن بگو بده لطفا هنوز درباره مورد سال مقدار میزان").split(" "));
const LONG_BODY = 4000;

/**
 * بازیابی قطعه برای پاسخ هوشمند: واژه‌ی کمیاب (نام کشور، «دیالیز») وزن بیشتری از واژه‌ی همه‌جاحاضر دارد و از متن بلند فقط مرتبط‌ترین
 * بخشش سنجیده می‌شود؛ وگرنه گزارش‌های بلند با هر پرسشی بالا می‌آیند. جست‌وجوی سایت همان searchIndex است.
 */
export function retrieve(items, question, limit = 6) {
  const terms = [...new Set(normalizeFa(question).replace(/[^\p{L}\p{N} ]+/gu, " ").split(" "))].filter((t) => t.length > 1 && !STOP.has(t));
  if (!terms.length) return [];
  const has = (text, t) => ` ${text.replace(/[^\p{L}\p{N}]+/gu, " ")} `.includes(` ${t}${t.length > 3 ? "" : " "}`);
  const df = new Map(terms.map((t) => [t, 0]));
  const cand = [];
  for (const it of items) {
    const hit = terms.filter((t) => it._norm.includes(t) && has(it._norm, t));
    for (const t of hit) df.set(t, df.get(t) + 1);
    if (hit.length) cand.push({ it, hit });
  }
  const perType = new Map();
  const w = (t) => Math.log(1 + items.length / (1 + df.get(t)));
  return cand
    .map(({ it, hit }) => {
      const title = normalizeFa(`${it.title} ${it.subtitle}`);
      const body = it.body?.length > LONG_BODY ? normalizeFa(relevantPassage(it.body, hit.join(" "))) : it._norm;
      let score = 0;
      for (const t of hit) score += (has(title, t) ? 2 : 0) * w(t) + (has(body, t) ? w(t) : 0);
      return { it, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((r) => r.it)
    // برآورد فقط برای کشوری که در پرسش آمده؛ و از هر نوع منبع حداکثر ۳ قطعه تا یک نوع همه‌ی جا را نگیرد
    .filter((it) => !it.id.startsWith("estimate:") || terms.some((t) => normalizeFa(it.id.slice(9)).split(" ").includes(t)))
    .filter((it) => { const c = (perType.get(it.typeLabel) || 0) + 1; perType.set(it.typeLabel, c); return c <= 3; })
    .slice(0, limit);
}
