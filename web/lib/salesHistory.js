import ExcelJS from "exceljs";
import { normalizeGrade, normalizeText } from "./salesFormat";
import { normalizeCountry } from "./salesParse";

// فهرست سفارش‌های سال‌های قبل بازرگانی («Indicator List»؛ قالبی متفاوت از Sales Report امسال) برای مقایسه‌ی سالانه.
//
// قاعده‌ها (تأیید کاربر ۲۰۲۶-۱۲-۲۱):
//  - فقط ردیفی که در ستون «Reg. Id» عدد ثبت شده «سفارش قطعی» است (کنسل‌شده‌ها بیرون).
//  - شماره‌ی فاکتور (Inv. No.) تکراری = ردیف تکراری؛ فقط اولین ردیف حساب می‌شود.
// نام خریدار و شخص تماس عمداً نگه داشته نمی‌شود (برای مقایسه لازم نیست). داده فقط روی دیسک سرور (salesHistoryStore.js).

const cellText = (v) => {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if (Array.isArray(v.richText)) return v.richText.map((p) => p.text).join("");
    if (v.result != null) return cellText(v.result);
    if (v.text != null) return cellText(v.text);
    return "";
  }
  return String(v);
};
const latin = (s) => String(s).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d));

const EXTRA_COUNTRY = {
  azer: "آذربایجان", azerbijan: "آذربایجان", afgh: "افغانستان", tajik: "تاجیکستان", turkmen: "ترکمنستان", kurdistan: "عراق",
  dubai: "امارات", uea: "امارات", syria: "سوریه", korea: "کره جنوبی", skorea: "کره جنوبی", yaman: "یمن", yemen: "یمن",
  indonisia: "اندونزی", indonesia: "اندونزی", tanzania: "تانزانیا", oman: "عمان",
};

/** «191009» (YYMMDD) ← ISO؛ رقم هفتم اضافه (غلط تایپی «2107070») نادیده گرفته می‌شود. */
export function parseYymmdd(v) {
  const s = latin(cellText(v)).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{2})(\d{2})(\d{2})\d?$/);
  if (!m) return null;
  const [y, mo, d] = [2000 + +m[1], +m[2], +m[3]];
  if (mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * تناژ یک ردیف. چند محموله‌ی یک سفارش («50+50»، چند خط، «1-250\n2-250») جمع می‌شود؛ متن داخل پرانتز، گرم/کیلوگرم
 * («4 Ton- 500 Gr»، «25kg» = اندازه‌ی کیسه) و ستاره حذف می‌شود. → { tons, combined } یا null.
 */
export function parseTons(v) {
  let s = latin(cellText(v)).replace(/\([^)]*\)/g, " ").replace(/\*/g, " ");
  s = s.split(/\r?\n/).map((l) => l.replace(/^\s*\d+\s*-\s*(?=\d)/, "")).join(" ");
  s = s.replace(/(\d),(\d{1,2})(?!\d)/g, "$1.$2").replace(/(\d),(\d{3})/g, "$1$2");
  s = s.replace(/\d+(\.\d+)?\s*(gr|g|kg|grams?)\b/gi, " ");
  const nums = (s.match(/\d+(\.\d+)?/g) || []).map(Number).filter((n) => n > 0);
  if (!nums.length) return null;
  return { tons: Math.round(nums.reduce((a, b) => a + b, 0) * 100) / 100, combined: nums.length > 1 };
}

export const isFirmRegId = (v) => {
  const t = latin(cellText(v));
  return /\d{3,}/.test(t) && !/cancel|کنسل|لغو/i.test(t);
};
export const invoiceKey = (v) => {
  const t = latin(cellText(v)).toUpperCase().replace(/[\s.\-_/\\]/g, "");
  return /\d{3,}/.test(t) ? t : null; // «*»، «No Num.» و خالی = بدون شماره (تکراری‌یابی نمی‌شود)
};

/** مقصد ترکیبی («UAE/Tanzania»، «indonisia & Tanzania») ← اولین کشور، با پرچم split. */
function country(v) {
  const full = normalizeText(cellText(v));
  const parts = full.split(/\s*(?:\/|&|،|,|\band\b)\s*/i).filter(Boolean);
  const raw = parts[0] || full;
  const c = countryOne(raw);
  return parts.length > 1 ? { ...c, split_from: full } : c;
}

function countryOne(raw) {
  const k = raw.toLowerCase().replace(/[^a-z]/g, "");
  if (EXTRA_COUNTRY[k]) return { name: EXTRA_COUNTRY[k], known: true };
  return normalizeCountry(raw);
}

const HEADERS = {
  date: /^date$/,
  country: /^country$/,
  tons: /^quan/,
  grade: /^others?$|^grade/,
  invoice: /^inv\.?\s*no/,
  reg_id: /^reg\.?\s*id/,
  pi: /^pi\s*num/,
};

/** بافر xlsx ← { rows, stats, warnings, errors }. */
export async function parseIndicatorListXlsx(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) return { rows: [], stats: {}, warnings: [], errors: ["فایل هیچ برگه‌ای ندارد."] };

  let cols = null;
  const raw = [];
  ws.eachRow({ includeEmpty: false }, (r, rowNumber) => {
    const cells = Array.from({ length: Math.max(r.cellCount, 18) }, (_, i) => normalizeText(cellText(r.getCell(i + 1).value)));
    const lower = cells.map((c) => c.toLowerCase());
    if (lower.some((c) => HEADERS.date.test(c)) && lower.some((c) => HEADERS.tons.test(c))) {
      if (!cols) {
        cols = {};
        for (const [key, re] of Object.entries(HEADERS)) {
          const i = lower.findIndex((c) => re.test(c));
          if (i >= 0) cols[key] = i;
        }
      }
      return; // سرتیتر (در هر صفحه‌ی چاپی تکرار شده)
    }
    if (!cols || !/^\d/.test(cells[0] || "")) return; // ردیف‌های بالای صفحه/توضیح
    raw.push({ rowNumber, r, cells });
  });
  if (!cols || cols.tons == null || cols.reg_id == null) {
    return { rows: [], stats: {}, warnings: [], errors: ["سرستون‌های Date / Quan.(MT) / Reg. Id پیدا نشد؛ این فایل قالب «Indicator List» نیست."] };
  }

  const warnings = [];
  const cellAt = (x, key) => (cols[key] == null ? null : x.r.getCell(cols[key] + 1).value);
  // تاریخ: خالی ← تاریخ ردیف قبل؛ تاریخی که با ردیف‌های قبل و بعد بیش از ۹۰ روز فاصله دارد (غلط تایپی سال) ← سال ردیف قبل
  const dates = raw.map((x) => parseYymmdd(cellAt(x, "date")));
  const DAY = 86400000;
  const far = (a, b) => a && b && Math.abs(Date.parse(a) - Date.parse(b)) > 90 * DAY;
  const fixedDates = [];
  for (let i = 0; i < raw.length; i++) {
    let d = dates[i];
    const prev = fixedDates[i - 1] || null;
    const next = dates.slice(i + 1).find(Boolean) || null;
    if (!d) {
      if (prev) warnings.push({ row: raw[i].rowNumber, message: "تاریخ نداشت؛ تاریخ ردیف قبل گذاشته شد" });
      d = prev;
    } else if (prev && far(d, prev) && (!next || far(d, next))) {
      const guess = `${prev.slice(0, 4)}${d.slice(4)}`;
      const ok = !far(guess, prev) || (next && !far(guess, next));
      warnings.push({ row: raw[i].rowNumber, message: `تاریخ «${cellText(cellAt(raw[i], "date"))}» با ردیف‌های کناری نمی‌خواند؛ ${ok ? `سال اصلاح شد (${guess})` : "تاریخ ردیف قبل گذاشته شد"}` });
      d = ok ? guess : prev;
    }
    fixedDates.push(d);
  }

  const rows = [];
  const errors = [];
  const seen = new Map();
  const stats = { total: raw.length, firm: 0, not_firm: 0, duplicates: 0, no_tons: 0, combined_tons: 0, unknown_country: 0 };
  raw.forEach((x, i) => {
    if (!isFirmRegId(cellAt(x, "reg_id"))) { stats.not_firm++; return; }
    const t = parseTons(cellAt(x, "tons"));
    if (!t) { stats.no_tons++; errors.push({ row: x.rowNumber, message: "سفارش قطعی بدون تناژ عددی؛ حساب نشد" }); return; }
    const inv = invoiceKey(cellAt(x, "invoice"));
    if (inv && seen.has(inv)) {
      stats.duplicates++;
      warnings.push({ row: x.rowNumber, message: `شماره‌ی فاکتور تکراری (همان ردیف ${seen.get(inv)})؛ حساب نشد` });
      return;
    }
    if (inv) seen.set(inv, x.rowNumber);
    if (t.combined) {
      stats.combined_tons++;
      warnings.push({ row: x.rowNumber, message: `تناژ «${cellText(cellAt(x, "tons")).replace(/\s+/g, " ").trim()}» ← جمع ${t.tons} تن` });
    }
    const c = country(cellAt(x, "country"));
    if (!c.known) stats.unknown_country++;
    if (c.split_from) warnings.push({ row: x.rowNumber, message: `چند مقصد «${c.split_from}» ← کل تناژ به ${c.name || "نامشخص"}` });
    const date = fixedDates[i];
    rows.push({
      row: x.rowNumber,
      date,
      year: date ? +date.slice(0, 4) : null,
      country: c.name || "نامشخص",
      tons: t.tons,
      grade: normalizeGrade(cellText(cellAt(x, "grade"))) || "نامشخص",
      invoice: inv,
    });
    stats.firm++;
  });
  stats.rows = rows.length;
  return { rows, stats, warnings, errors };
}

// ------------------------------------------------------------------------------------------ مقایسه‌ی سالانه
const r1 = (n) => Math.round(n * 10) / 10;
const sumTons = (rs) => r1(rs.reduce((a, r) => a + (r.tons || 0), 0));
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);

/**
 * history: ردیف‌های parseIndicatorListXlsx؛ current: ردیف‌های قطعی (پس از قاعده‌ی پرداخت) گزارش فروش امسال.
 * cutoff: «تا همین روز سال» (MM-DD) = آخرین تاریخ گزارش امسال، یا امروز.
 */
export function compareYears(history, current = [], { today = new Date().toISOString().slice(0, 10), topCountries = 12 } = {}) {
  const curYear = +today.slice(0, 4);
  const curDated = current.filter((r) => r.date && +r.date.slice(0, 4) === curYear);
  const cutoff = (curDated.length ? curDated.map((r) => r.date).sort().at(-1) : today).slice(5);
  const sources = [
    ...history.filter((r) => r.year).map((r) => ({ ...r, source: "history" })),
    ...curDated.map((r) => ({ date: r.date, year: curYear, country: r.country, tons: r.tons, grade: r.grade, source: "current" })),
  ];
  const key = (r) => `${r.year}|${r.source}`;
  const groups = new Map();
  for (const r of sources) (groups.get(key(r)) || groups.set(key(r), []).get(key(r))).push(r);
  const years = [...groups.entries()]
    .map(([k, rs]) => {
      const [year, source] = k.split("|");
      const ytd = rs.filter((r) => r.date.slice(5) <= cutoff);
      return {
        year: +year, source, orders: rs.length, tons: sumTons(rs), ytd_orders: ytd.length, ytd_tons: sumTons(ytd),
        countries: new Set(rs.map((r) => r.country)).size, first: rs.map((r) => r.date).sort()[0], last: rs.map((r) => r.date).sort().at(-1),
      };
    })
    .sort((a, b) => a.year - b.year || (a.source === "history" ? -1 : 1));
  // رشد نسبت به سال قبل: برای سال جاری با منبع «گزارش امسال» در برابر همان بازه‌ی سال قبل (ytd)
  for (const y of years) {
    const prev = years.find((p) => p.year === y.year - 1 && p.source === "history") || years.find((p) => p.year === y.year - 1);
    if (!prev) continue;
    y.ytd_change_pct = pct(y.ytd_tons, prev.ytd_tons);
    if (y.year < curYear) y.change_pct = pct(y.tons, prev.tons);
  }

  const yearCols = [...new Set(years.map((y) => `${y.year}|${y.source}`))];
  const pivot = (field, limit) => {
    const m = new Map();
    for (const r of sources) {
      const k = r[field] || "نامشخص";
      const row = m.get(k) || m.set(k, { name: k, total: 0, by: {} }).get(k);
      const col = `${r.year}|${r.source}`;
      row.by[col] = r1((row.by[col] || 0) + r.tons);
      row.total += r.tons;
    }
    const list = [...m.values()].sort((a, b) => b.total - a.total).map((x) => ({ ...x, total: r1(x.total) }));
    return limit ? list.slice(0, limit) : list;
  };
  return { cutoff, cur_year: curYear, years, columns: yearCols, countries: pivot("country", topCountries), grades: pivot("grade") };
}
