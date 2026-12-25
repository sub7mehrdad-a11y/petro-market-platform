import fs from "fs";
import path from "path";

// data/ و reports/ کنار web/ هستن (خواهر پوشه)، نه داخلش — چون هم اسکریپت‌های
// پایتون و هم سایت باید بهشون دسترسی داشته باشن.
const ROOT = path.join(process.cwd(), "..");
const DATA_DIR = path.join(ROOT, "data");
const REPORTS_DIR = path.join(ROOT, "reports");
const MANIFEST_FILE = path.join(REPORTS_DIR, "manifest.json");

function readJsonSafe(filePath, fallback) {
  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

// کاربران سیستم لاگین (data/users.json) — نگاه کن web/lib/auth.js و
// web/scripts/manage-users.mjs برای ساخت/ویرایش.
// اولویت با env «PLATFORM_USERS_JSON» (آرایه‌ی JSON همان قالب فایل): هش رمزها بیرون از مخزن عمومی
// نگه داشته می‌شن. اگه env نبود یا نامعتبر بود، به فایل برمی‌گرده.
export function getUsers() {
  let base = null;
  const fromEnv = process.env.PLATFORM_USERS_JSON;
  if (fromEnv) {
    try {
      const parsed = JSON.parse(fromEnv);
      if (Array.isArray(parsed) && parsed.length > 0) base = parsed;
    } catch {}
  }
  if (!base) base = readJsonSafe(path.join(DATA_DIR, "users.json"), []);
  // کاربران افزوده (مثلاً کارشناسان بازرگانی) در env «PLATFORM_EXTRA_USERS_JSON»: بدون دست‌زدن به متغیر اصلی ادغام می‌شوند؛
  // اگر نام کاربری تکراری بود نسخه‌ی افزوده جایگزین می‌شود. ساخت مقدار: node scripts/make-users-env.mjs
  const extraRaw = process.env.PLATFORM_EXTRA_USERS_JSON;
  if (extraRaw) {
    try {
      const extra = JSON.parse(extraRaw);
      if (Array.isArray(extra) && extra.length > 0) {
        const names = new Set(extra.map((u) => String(u.username).toLowerCase()));
        return [...base.filter((u) => !names.has(String(u.username).toLowerCase())), ...extra];
      }
    } catch {}
  }
  return base;
}

export function findUserByUsername(username) {
  const normalized = String(username || "").trim().toLowerCase();
  return getUsers().find((u) => u.username.toLowerCase() === normalized) || null;
}

export function getPriceHistory() {
  return readJsonSafe(path.join(DATA_DIR, "price_history.json"), []);
}

// خروجی روتین ماهانه‌ی بررسی Intratec (نمونه‌ی رایگان محدود) — همون ارقام
// توی price_history.json هم منعکس شده (برای دیده‌شدن توی داشبورد اصلی)،
// این تابع فقط برای دسترسی مستقیم به تاریخچه‌ی کامل رکوردهاست.
export function getIntratecMonthly() {
  return readJsonSafe(path.join(DATA_DIR, "intratec_monthly.json"), []);
}

// price_history.json کشورها رو به انگلیسی ساده ثبت می‌کنه ("Turkey"، "China")،
// نه اسم رسمی country_name_map.json ("Türkiye") و نه فارسی سایت ("ترکیه"). دو
// جا (قیمت‌های زنده‌ی گزارش‌های هوشمند و جدول قیمت صفحه‌ی هر کشور) با اسم فارسی
// جست‌وجو می‌کردن و همیشه، برای همه‌ی کشورها، خالی برمی‌گشتن — این alias همون
// چندتا استثنا رو به نام رسمی country_name_map.json وصل می‌کنه.
const PRICE_COUNTRY_EN_ALIASES = { Turkey: "Türkiye", USA: "United States of America" };

function priceCountryToFa(enName, nameMap) {
  if (!enName) return null;
  const base = enName.replace(/\s*\(.*?\)\s*$/, "").trim(); // "Turkey (Intratec)" -> "Turkey"
  const key = PRICE_COUNTRY_EN_ALIASES[base] || base;
  return nameMap[key]?.fa || null;
}

export function getFlatPriceRecords() {
  const batches = getPriceHistory();
  const nameMap = readJsonSafe(path.join(ROOT, "scripts", "country_name_map.json"), {});
  const rows = [];
  for (const batch of batches) {
    for (const r of batch.records || []) {
      rows.push({ ...r, batch_date: batch.date, country_fa: priceCountryToFa(r.country_or_region, nameMap) });
    }
  }
  return rows;
}

export function getNewsAnalysis() {
  const log = readJsonSafe(path.join(DATA_DIR, "news_analysis_log.json"), []);
  return [...log].sort((a, b) => (a.date < b.date ? 1 : -1));
}

export function getReportsManifest() {
  return readJsonSafe(MANIFEST_FILE, []);
}

// گزارش‌های اختصاصیِ یک اتحادیه (فیلد country برابر با برچسبش توی
// UNION_REPORT_LABELS) — برای صفحه‌ی /unions/[id]. اتحادیه‌ای که هنوز گزارش
// اختصاصی نداره، آرایه‌ی خالی می‌گیره.
export function getReportsForUnion(unionId) {
  const label = UNION_REPORT_LABELS[unionId];
  if (!label) return [];
  return getReportsManifest().filter((r) => r.country === label);
}

export function getReportsDir() {
  return REPORTS_DIR;
}

export function getManifestFile() {
  return MANIFEST_FILE;
}

// اصلاح ایمیل‌های برگشتی (outreachEmailRepair.js): ایمیل تأییدشده‌ی جایگزین روی دیسک دائمی کنار وضعیت پیگیری نگه‌داری
// می‌شود (نه در مخزن)، تا بدون دیپلوی اعمال شود. فقط وقتی اعمال می‌شود که ایمیل مخزن هنوز همان ایمیل غلط (bad_email)
// باشد — اگر بعداً خودِ مخزن اصلاح شد، این لایه کنار می‌رود و چیزی را پایمال نمی‌کند.
function readEmailOverrides() {
  // همان مسیر outreachFollowupState.js (کنار لاگ ارسال)
  const file = path.join(path.dirname(getOutreachSentStatePath()), "outreach_followup_state.json");
  return readJsonSafe(file, {}).email_overrides || {};
}

export function getCompanies() {
  const base = readJsonSafe(path.join(DATA_DIR, "companies.json"), []);
  const ov = readEmailOverrides();
  if (Object.keys(ov).length === 0) return base;
  const norm = (e) => String(e || "").trim().toLowerCase();
  return base.map((c) => {
    const o = ov[c.id];
    if (!o?.email || norm(c.email) !== norm(o.bad_email)) return c;
    return { ...c, email: o.email, email_overridden: true };
  });
}

// اسم رسمی ISO توی country_name_map.json برای بعضی کشورها توی یک ایمیل
// فروش عجیب/رسمی به نظر می‌رسه ("Iran, Islamic Republic of")؛ این چندتا
// استثنا رو به شکل متداول انگلیسی برمی‌گردونه، بقیه از همون نام رسمی می‌آد.
const COUNTRY_EN_FRIENDLY_OVERRIDES = {
  "Russian Federation": "Russia",
  "Türkiye": "Turkey",
  "Syrian Arab Republic": "Syria",
  "Moldova, Republic of": "Moldova",
  "Viet Nam": "Vietnam",
  "Iran, Islamic Republic of": "Iran",
  "Korea, Republic of": "South Korea",
  "Tanzania, United Republic of": "Tanzania",
  "Venezuela, Bolivarian Republic of": "Venezuela",
  "Bolivia, Plurinational State of": "Bolivia",
  "Lao People's Democratic Republic": "Laos",
  "Brunei Darussalam": "Brunei",
};

// برای بخش «ایمیل معرفی» — تنها جایی که اسم انگلیسیِ روان (نه فارسی سایت، نه
// نام رسمی ISO) کشور لازمه، چون متن ایمیل به مخاطب بین‌المللی به انگلیسیه.
export function getCountryEnglishName(countryFa) {
  const nameMap = readJsonSafe(path.join(ROOT, "scripts", "country_name_map.json"), {});
  for (const [en, info] of Object.entries(nameMap)) {
    if (info?.fa === countryFa) {
      return COUNTRY_EN_FRIENDLY_OVERRIDES[en] || en;
    }
  }
  return countryFa;
}

// از scripts/ingest_sent_emails.py (کمپین قدیمی) + هر ارسال واقعی جدید از
// طریق صفحه‌ی «ایمیل معرفی». بر اساس خودِ آدرس ایمیل چک می‌شه، نه id شرکت —
// چون آدرس‌های کمپین قدیمی همیشه با شرکت فعلی دیتابیس یک‌به‌یک نیستن.
// لاگ ایمیل‌های ارسال‌شده‌ی outreach دو بخش داره:
//  - baseline: data/email_outreach_sent.json توی ریپو (کمپین‌های قبلی، فقط‌خواندنی
//    روی سرور — با هر دیپلوی از گیت برمی‌گرده).
//  - state: ارسال‌های جدیدِ سایت. روی Liara دیسک کانتینر با هر دیپلوی پاک می‌شه،
//    پس مسیرش با OUTREACH_STATE_DIR روی یک دیسک دائمی (مثلاً /app/persist) می‌رود.
//    بدون این متغیر (توسعه‌ی محلی) همون فایل baseline است.
const OUTREACH_BASELINE_FILE = path.join(DATA_DIR, "email_outreach_sent.json");

export function getOutreachSentStatePath() {
  const dir = process.env.OUTREACH_STATE_DIR;
  return dir ? path.join(dir, "email_outreach_sent.json") : OUTREACH_BASELINE_FILE;
}

// فقط ارسال‌های جدید (فایل state) — برای نوشتن (append) توی send/route.js.
export function getOutreachSentStateOnly() {
  return readJsonSafe(getOutreachSentStatePath(), []);
}

export function getEmailOutreachSent() {
  const baseline = readJsonSafe(OUTREACH_BASELINE_FILE, []);
  if (getOutreachSentStatePath() === OUTREACH_BASELINE_FILE) return baseline;
  return [...baseline, ...getOutreachSentStateOnly()];
}

export function getExhibitions() {
  return readJsonSafe(path.join(DATA_DIR, "exhibitions.json"), []);
}

export function getExhibition(id) {
  return getExhibitions().find((e) => e.id === id) || null;
}

// خروجی scripts/enrich_exhibitions.py — صنایع حاضر + خلاصه‌ی عملکرد دوره‌های قبل.
export function getExhibitionReport(id) {
  const reports = readJsonSafe(path.join(DATA_DIR, "exhibition_reports.json"), {});
  return reports[id] || null;
}

export function getParsedReport(id) {
  const manifest = getReportsManifest();
  const entry = manifest.find((r) => r.id === id);
  if (!entry || !entry.parsed_path) return null;
  const parsed = readJsonSafe(path.join(REPORTS_DIR, entry.parsed_path), null);
  return parsed ? { ...parsed, manifest: entry } : null;
}

// نگاشت شناسه‌ی اتحادیه → برچسبی که گزارش‌های اختصاصی همون اتحادیه (توی
// REPORTS اسکریپت ingest_reports.py) با فیلد country ثبت می‌شن — دقیقاً مثل
// «جهانی» برای گزارش‌های پس‌زمینه، یک برچسب غیر-کشوریه. اتحادیه‌ی جدیدی که
// گزارش اختصاصی گرفت، یک ورودی این‌جا اضافه می‌کنه.
export const UNION_REPORT_LABELS = { eaeu: "اوراسیا", cis: "سی‌آی‌اس", gcc: "شورای همکاری خلیج فارس" };

// فهرست همه‌ی کشورهایی که حداقل توی یکی از منابع (شرکت/نمایشگاه/گزارش/قیمت) هستن.
// «جهانی» یک کشور واقعی نیست — برچسب گزارش‌های پس‌زمینه‌ی سراسری (مثل بازار
// جهانی سودا اش) که به هیچ کشور خاصی مربوط نمی‌شن؛ برچسب‌های UNION_REPORT_LABELS
// هم همین‌طور (مثلاً «اوراسیا» برچسب گزارش اختصاصی اتحادیه‌ست، نه کشور) — هیچ‌کدوم
// نباید توی صفحه‌ی /countries یا محاسبات فاصله/شریک‌تجاری ظاهر بشن.
const NON_COUNTRY_LABELS = new Set(["جهانی", ...Object.values(UNION_REPORT_LABELS)]);

export function getCountries() {
  const set = new Set();
  for (const c of getCompanies()) if (c.country) set.add(c.country);
  for (const e of getExhibitions()) if (e.country) set.add(e.country);
  for (const r of getReportsManifest()) if (r.country) set.add(r.country);
  for (const name of Object.keys(getTradeMap())) set.add(name);
  for (const label of NON_COUNTRY_LABELS) set.delete(label);
  return Array.from(set).sort();
}

// خروجی scripts/ingest_trade_map.py — آمار جهانی صادرات/واردات محصول (ITC
// Trade Map، ۲۰۲۵) به تفکیک کشور. توجه: این داده دوطرفه نیست (نمی‌گه کدام
// کشور از کدام کشور می‌خره)، فقط رتبه‌بندی کلی جهانی هر کشوره.
export function getTradeMap() {
  return readJsonSafe(path.join(DATA_DIR, "trade_map_2025.json"), {});
}

export function getTradeMapForCountry(country) {
  return getTradeMap()[country] || null;
}

export function getCountrySummary(country) {
  const companies = getCompanies().filter((c) => c.country === country);
  const exhibitions = getExhibitions().filter((e) => e.country === country);
  const reports = getReportsManifest().filter((r) => r.country === country);
  const prices = getFlatPriceRecords().filter((p) => p.country_fa === country);
  return { companies, exhibitions, reports, prices };
}

export function getCompetitors() {
  return readJsonSafe(path.join(DATA_DIR, "competitors.json"), {});
}

export function getCompetitor(id) {
  return getCompetitors()[id] || null;
}

// آیا این کشور یک پروفایل رقیب اختصاصی داره (ترکیه/چین/روسیه)؟ برای نشان
// «گزارش اختصاصی» روی کارت صفحه‌ی کشورها — قبلاً فقط country_profiles.json
// (داده‌ی جغرافیایی/فاصله، بی‌ربط به عمق تحقیق) رو چک می‌کرد و چین/روسیه رو
// جا می‌نداخت با اینکه پروفایل رقیب کامل دارن.
export function getCompetitorForCountry(country) {
  const competitors = getCompetitors();
  return Object.values(competitors).find((c) => c.name === country) || null;
}

// خروجی ایجنت‌های رصد اختصاصی رقبا (scripts/turkey_watch_bot.py, scripts/china_watch_bot.py) — جدیدترین اول.
function readWatchLog(fileName) {
  const log = readJsonSafe(path.join(DATA_DIR, fileName), []);
  return [...log].sort((a, b) => (a.generated_at < b.generated_at ? 1 : -1));
}

export function getTurkeyWatchLog() {
  return readWatchLog("turkey_watch_log.json");
}

export function getChinaWatchLog() {
  return readWatchLog("china_watch_log.json");
}

// نگاشت شناسه‌ی رقیب → گیرنده‌ی لاگ رصد روزانه‌اش (برای صفحه‌ی [id] و ایندکس جست‌وجو).
export const COMPETITOR_WATCH_LOG_GETTERS = {
  turkey: getTurkeyWatchLog,
  china: getChinaWatchLog,
};

// خروجی scripts/transit_watch_bot.py — پست‌های اعلام‌بار/کرایه از کانال‌های
// تلگرامی، برای بخش «تحلیل ترانزیت».
export function getTransitLog() {
  return readWatchLog("transit_log.json");
}

// همه‌ی پست‌های همه‌ی روزها را مسطح می‌کند (نه دسته‌بندی‌شده بر اساس روز اجرا)
// چون برای نمایش/تحلیل، خود پست‌ها مهم‌ان نه دسته‌ی روزانه‌شان.
//
// حذف تکراری‌ها ضروری است: یک پست اعلام‌بار چند روز روی کانال می‌ماند و در هر
// اجرای روزانه دوباره برداشت می‌شود. بدون این کار، یک محموله‌ی واحد چند بار در
// میانگین نرخ شمرده می‌شد و نمونه را بزرگ‌تر از چیزی که هست نشان می‌داد.
export function getTransitEntries() {
  const seen = new Set();
  const out = [];
  for (const batch of getTransitLog()) {
    for (const e of batch.entries || []) {
      // عمداً بدون note: مدل هر روز همان پست را با جمله‌بندی متفاوت خلاصه می‌کند،
      // پس note پایدار نیست. مسیر + تناژ + مبلغ، اثرانگشت پایدار یک محموله است.
      const key = [e.origin, e.destination, e.tonnage, e.price_amount]
        .map((v) => String(v ?? ""))
        .join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...e, batch_date: batch.date });
    }
  }
  return out;
}

// مختصات شهرها/مرزهایی که مسیرشون توی داده‌ی رصدشده دیده شده — منبع مشترک
// با scripts/transit_geo.py (همون فایل، دو مصرف‌کننده) تا دِریفت نکنن.
export function getTransitPlaces() {
  return readJsonSafe(path.join(DATA_DIR, "transit_places.json"), {});
}

// کریدورهای بین‌المللی ترانزیت (ریلی/جاده‌ای/دریایی) — طول مسیر، زمان تخمینی
// و هزینه‌ی هر TEU (وقتی منبع مستند داشت). برخلاف getTransitRateEstimate
// (کرایه‌ی جاده‌ای داخلی ایران، از پست‌های روزانه‌ی اعلام‌بار)، این یک عکسِ
// نسبتاً ایستای زیرساخت بین‌المللیه؛ عمدتاً از گزارش EDB «شبکه‌ی حمل‌ونقل
// اوراسیا» + چند مسیر دریایی/مرزی که منبعشون هنوز «estimate-needs-verification»
// علامت خورده (نه عدد جعلی).
export function getTransitCorridors() {
  return readJsonSafe(path.join(DATA_DIR, "transit_corridors.json"), null);
}

// میانه (نه میانگین) — چون نمونه کوچک است و یک پست پرت (مثل یک مسیر خیلی کوتاه
// با کرایه‌ی مقطوع) میانگین را کاملاً جابه‌جا می‌کند.
function median(nums) {
  if (nums.length === 0) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// صدکِ خطی (linear interpolation) روی آرایه‌ی مرتب‌شده — برای p10/p90.
function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.min(lo + 1, sorted.length - 1);
  const frac = idx - lo;
  return sorted[lo] + (sorted[hi] - sorted[lo]) * frac;
}

function summarize(values) {
  if (values.length === 0) {
    return { median: null, sampleSize: 0, min: null, max: null, p10: null, p90: null };
  }
  const sorted = [...values].sort((a, b) => a - b);
  return {
    median: median(values),
    sampleSize: values.length,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    // p10/p90 (نه min/max خام) برای بازه‌ی نمایشی — یک پست تک‌افتاده‌ی غلط‌خوانده‌شده
    // (مثلاً یک پست که مدل قیمتش رو اشتباه استخراج کرده) می‌تونه min/max خام رو به
    // شکل مضحکی جابه‌جا کنه (مثلاً بازه‌ای از ۱۸۹ تومان تا ۲۵۷ میلیون تومان برای
    // یک کامیون)؛ صدکِ ۱۰ تا ۹۰ دقیقاً همون منطق «میانه به‌جای میانگین» بالا رو
    // برای «بازه» هم اعمال می‌کنه — بدون حذف داده، فقط دو سر افراطی رو کم‌وزن می‌کنه.
    p10: percentile(sorted, 0.1),
    p90: percentile(sorted, 0.9),
  };
}

// نرخ‌های مشاهده‌شده از پست‌های واقعی اعلام‌بار (فقط ریالی/تومانی).
//
// دو نرخ جدا برمی‌گردد چون بیشتر پست‌ها تناژ نمی‌نویسند و فقط کرایه‌ی کل ماشین
// را اعلام می‌کنند:
//   perKm    — تومان به ازای هر کیلومتر برای یک کامیون (نمونه‌ی بزرگ‌تر)
//   perTonKm — تومان به ازای هر تن-کیلومتر (فقط پست‌هایی که تناژ هم داشتند)
export function getTransitRateEstimate() {
  const entries = getTransitEntries().filter((e) => e.price_currency === "IRR");
  return {
    perKm: summarize(entries.filter((e) => e.rate_per_km != null).map((e) => e.rate_per_km)),
    perTonKm: summarize(
      entries.filter((e) => e.rate_per_ton_km != null).map((e) => e.rate_per_ton_km)
    ),
  };
}

// خروجی scripts/ingest_import_suppliers.py — واردات یک کشور به تفکیک مبدأ.
// برخلاف top_trade_partners در country_profiles.json (که هوش مصنوعی از متن
// گزارش‌ها بیرون کشیده)، این داده مستقیم از ITC می‌آید و عدد دقیق دارد.
export function getImportSuppliers(country) {
  const all = readJsonSafe(path.join(DATA_DIR, "import_suppliers.json"), {});
  return all[country] || null;
}

// خروجی scripts/ingest_market_share_history.py — سهم چندسالهٔ هر کشور مبدأ از
// بازار یک مقصد (یا از صادرات جهانی)، نه فقط یک سال. سؤالی که SupplierBreakdown
// جواب نمی‌دهد: سهم چه کسی دارد رشد/افت می‌کند، و آن سهمِ ازدست‌رفته را چه کسی
// می‌گیرد. منبع: WITS (آینه‌ی عمومی UN Comtrade)، نه ITC Trade Map.
export function getMarketShareHistory(country) {
  const all = readJsonSafe(path.join(DATA_DIR, "market_share_history.json"), { markets: {} });
  return Object.values(all.markets || {}).find((m) => m.importer_fa === country) || null;
}

// نسخه‌ی جهانی همان فایل — سهم بزرگ‌ترین صادرکنندگان از «سبد هسته‌ی قابل
// مقایسه» (نه کل صادرات جهانی؛ توضیح در data.markets.global.note_fa).
export function getGlobalMarketShareHistory() {
  const all = readJsonSafe(path.join(DATA_DIR, "market_share_history.json"), { markets: {} });
  return all.markets?.global || null;
}

// خروجی scripts/ingest_iran_exports.py — صادرات واقعی ایران (نه واردات جهانی)
// به تفکیک کشور مقصد، مستقیم از آمار رسمی گمرک جمهوری اسلامی ایران (IRICA).
// فقط برای صفحه‌ی خودِ ایران معنا داره؛ برخلاف بقیه‌ی داده‌های تجاری سایت که
// از ITC Trade Map میان (دیدگاه واردکننده)، این یکی دیدگاه خودِ صادرکننده‌ست.
export function getIranExports() {
  return readJsonSafe(path.join(DATA_DIR, "iran_exports.json"), null);
}

// برای نمایش «صادرات ایران به این کشور» بالای صفحه‌ی هر کشور مقصد (نه فقط
// صفحه‌ی خودِ ایران) — همون دیتای iran_exports.json، فقط یک ردیف پیدا می‌شه.
export function getIranExportToCountry(country) {
  const data = getIranExports();
  if (!data) return null;
  return data.destinations_1404_10m.find((d) => d.country_fa === country) || null;
}

// خروجی scripts/ingest_country_population.py (World Bank Open Data، آخرین سال موجود هر کشور).
export function getCountryPopulation(country) {
  const data = readJsonSafe(path.join(DATA_DIR, "country_population.json"), {});
  return data[country] || null;
}

// مصرف سرانه + برآورد بازار مصرف هر کشور (تن در سال).
//
// برای ۱۱ کشوری که رقم سرانه‌ی واقعی/برآوردی مستقیم دارن (از گزارش «مصرف
// جهانی جوش شیرین»)، همون رقم استفاده می‌شه. برای بقیه‌ی کشورها، به‌جای یک
// میانگین جهانی ثابت (که کاربر درست گفت تلورانسش خیلی زیاده — یک کشور اروپایی
// و یک کشور کم‌درآمد آفریقایی نباید عدد یکسان بگیرن)، بر اساس سطح توسعه‌ی
// کشور (developed / developing / least_developed — از سطح درآمد World Bank،
// در ingest_country_population.py) یکی از سه میانگین tier_averages استفاده
// می‌شه. اگه تیر کشور نامشخص بود (چند مورد خیلی کوچیک/بدون طبقه‌بندی)، به
// میانگین جهانی برمی‌گردیم — نه اینکه چیزی نشون ندیم.
//
// همیشه با is_population_based=true مشخص می‌شه که این یک برآورده، نه رقم
// گزارش‌شده‌ی واقعی آن کشور.
export function getPerCapitaConsumption(country) {
  const data = readJsonSafe(path.join(DATA_DIR, "per_capita_consumption.json"), null);
  if (!data) return null;

  const explicit = data.countries.find((c) => c.country_fa === country);
  const popInfo = getCountryPopulation(country);
  const population = popInfo?.population ?? null;

  if (explicit) {
    return {
      ...explicit,
      is_population_based: false,
      population,
      estimated_tons: population != null ? Math.round((population * explicit.kg_per_capita) / 1000) : null,
    };
  }

  // بدون رقم مستقیم: فقط اگه جمعیت داشته باشیم برآورد می‌سازیم؛ وگرنه چیزی
  // نداریم که نشون بدیم (نه یک عدد بی‌پایه).
  if (population == null) return null;

  const tierInfo = popInfo?.tier ? data.tier_averages?.[popInfo.tier] : null;
  const kgPerCapita = tierInfo?.kg_per_capita ?? data.world_average_kg_per_capita;

  return {
    country_fa: country,
    kg_per_capita: kgPerCapita,
    tier: popInfo?.tier || null,
    is_estimated: true,
    is_population_based: true,
    population,
    estimated_tons: Math.round((population * kgPerCapita) / 1000),
  };
}

// خروجی برداشت دستی «پژوهش اتحادیه‌های اقتصادی جهان» (data/trade_unions.json)
// — کدام کشورها عضو کدام اتحادیه/پیمان تجاری چندجانبه‌اند، وضعیت ایران در هر
// کدام، و کاربردش برای صادرات جوش شیرین. برخلاف بقیه‌ی داده‌های تجاری سایت،
// این فایل خروجی یک ایجنت خودکار نیست؛ یک سند تحقیقی ثابت است که فقط با
// انتشار پژوهش جدید به‌روز می‌شود.
export function getTradeUnions() {
  const data = readJsonSafe(path.join(DATA_DIR, "trade_unions.json"), { unions: {} });
  return data.unions || {};
}

export function getTradeUnion(id) {
  return getTradeUnions()[id] || null;
}

// همه‌ی اتحادیه‌هایی که یک کشور در آن‌ها عضو/ناظر/شریک/وابسته است — برای بخش
// «عضویت در پیمان‌های تجاری» در پروفایل هر کشور. یک کشور می‌تواند هم‌زمان در
// چند اتحادیه باشد (مثلاً روسیه هم در EAEU هم در CIS و SCO و BRICS).
const UNION_RELATION_FIELDS = [
  ["members", "member"],
  ["observers", "observer"],
  ["partner_countries", "partner"],
  ["associate_countries", "associate"],
];

export function getUnionsForCountry(countryFa) {
  const unions = getTradeUnions();
  const result = [];
  for (const u of Object.values(unions)) {
    for (const [field, relation] of UNION_RELATION_FIELDS) {
      if (u[field]?.includes(countryFa)) {
        result.push({ ...u, relation });
        break;
      }
    }
  }
  return result;
}

// یک شکل یکسان از «واردات این کشور به تفکیک مبدأ» — بدون توجه به این‌که کدام
// اسکریپت آن را ساخته. اولویت با import_suppliers.json (مستقیم از ITC، سال
// ۲۰۲۵)؛ اگر نبود، آخرین سالِ market_share_history.json (WITS). این دو تنها
// منابعی روی سایت‌ان که واردات یک کشور را ردیف‌به‌ردیف به تفکیک مبدأ می‌دهند —
// real_trade_stats و top_trade_partners فقط چند رقم دستی/روایی دارند، نه یک
// جدول کامل قابل جمع‌بندی.
// تفکیک واردات از روی «گزارش تحلیلی» خود کشور (data/country_profiles.json یا
// competitors.json → report_import_breakdown). طبق قاعده‌ی پروژه (گزارش اختصاصی
// جایگزین Trade Map می‌شود)، اگر برای کشوری وجود داشته باشد بر ITC/WITS اولویت دارد.
// ارزش دلاری عمداً null است: گزارش‌ها حجم (تن) برآورد کرده‌اند، نه ارزش.
function getReportImportBreakdown(country) {
  const rb =
    getCountryProfile(country)?.report_import_breakdown ||
    getCompetitorForCountry(country)?.report_import_breakdown;
  if (!rb?.total_tons || !rb.suppliers?.length) return null;
  return {
    source: "report",
    year: rb.year,
    note: rb.note || null,
    total_usd_k: null,
    total_tons: rb.total_tons,
    suppliers: rb.suppliers.map((sp) => {
      const tons = sp.tons != null ? sp.tons : Math.round((sp.share_pct / 100) * rb.total_tons);
      return {
        country: sp.country,
        value_usd_k: null,
        tons,
        share_pct: sp.share_pct != null ? sp.share_pct : round1((tons / rb.total_tons) * 100),
      };
    }),
  };
}

export const hhiLevel = (h) => (h < 1500 ? "پراکنده" : h <= 2500 ? "تمرکز متوسط" : "متمرکز");

// شاخص هرفیندال–هیرشمن تمرکز تأمین‌کنندگان (۰ تا ۱۰٬۰۰۰) فقط از جدول واردات «گزارش اختصاصی» کشور.
// ردیف «سایر» (مبدأهای تجمیع‌شده) در مجموع مربع سهم‌ها نمی‌آید، پس رقم کران پایین است.
export function getReportSupplierHhi(country) {
  const rb = getReportImportBreakdown(country);
  if (!rb) return null;
  const isOther = (c) => /^(سایر|دیگر|other)/i.test(String(c || "").trim());
  const rows = rb.suppliers.filter((s) => s.share_pct != null && !isOther(s.country));
  if (!rows.length) return null;
  const hhi = Math.round(rows.reduce((a, s) => a + s.share_pct ** 2, 0));
  return {
    hhi,
    year: rb.year,
    level: hhiLevel(hhi),
    lower_bound: rows.length < rb.suppliers.length,
  };
}

export function getCountryImportBreakdown(country) {
  const fromReport = getReportImportBreakdown(country);
  if (fromReport) return fromReport;

  const direct = getImportSuppliers(country);
  if (direct?.suppliers?.length) {
    return {
      source: "import_suppliers",
      year: direct.year,
      total_usd_k: direct.total?.value_usd_k ?? null,
      suppliers: direct.suppliers.map((s) => ({
        country: s.country,
        value_usd_k: s.value_usd_k ?? null,
        tons: s.quantity_unit === "Tons" ? s.quantity ?? null : null,
        share_pct: s.share_pct ?? null,
      })),
    };
  }

  const history = getMarketShareHistory(country);
  const lastYear = history?.years?.[history.years.length - 1];
  if (lastYear?.suppliers?.length) {
    return {
      source: "market_share_history",
      year: lastYear.year,
      total_usd_k: lastYear.total_usd_k ?? null,
      suppliers: lastYear.suppliers.map((s) => ({
        country: s.country_fa,
        value_usd_k: s.value_usd_k ?? null,
        tons: s.quantity_kg != null ? Math.round(s.quantity_kg / 1000) : null,
        share_pct: s.share_pct ?? null,
      })),
    };
  }

  return null;
}

function round1(n) {
  return n == null ? null : Math.round(n * 10) / 10;
}

// جمع‌بندی تجارت یک اتحادیه: از میان کشورهای عضو، هر کدام که تفکیک واردات
// داشته باشند (getCountryImportBreakdown)، سهم تأمین‌کننده‌های «داخل همین
// اتحادیه» در برابر «خارج از اتحادیه» را جدا می‌کند و در سطح کل اتحادیه جمع
// می‌زند. عمداً یک رقم ذخیره‌شده/دستی نیست — هر بار از روی همان داده‌ی
// کشورهایی که تا الان تحقیق شده‌اند محاسبه می‌شود؛ یعنی با هر کشور جدیدی که
// import_suppliers.json یا market_share_history.json برایش تکمیل شود، رقم
// اتحادیه‌اش هم خودکار به‌روزتر می‌شود، بدون این‌که کسی عددی را دستی ویرایش کند.
//
// چرا فقط بر پایه‌ی ارزش (USD)، نه تناژ: تناژ فقط برای بعضی ردیف‌ها موجود است؛
// جمع‌زدن تناژ ردیف‌های ناقص در کنار هم عددی می‌سازد که به‌ظاهر دقیق ولی واقعاً
// گمراه‌کننده است. کل اتحادیه فقط برحسب ارزش جمع می‌شود؛ تناژ فقط در سطح هر
// عضو (که خودش کامل است) نشان داده می‌شود.
export function getUnionTradeStats(unionId) {
  const union = getTradeUnion(unionId);
  if (!union?.members?.length) return null;

  const memberSet = new Set(union.members);
  let totalUsdK = 0;
  let intraUsdK = 0;
  let totalTons = 0;
  let intraTons = 0;
  let membersWithData = 0;
  let membersWithTons = 0;

  const memberRows = union.members.map((member) => {
    const breakdown = getCountryImportBreakdown(member);
    if (!breakdown) {
      return { country: member, hasData: false };
    }
    membersWithData += 1;

    const isIntra = (sp) => sp.country !== member && memberSet.has(sp.country);
    const sumOf = (list, key) => list.reduce((acc, r) => acc + (r[key] || 0), 0);

    const usdTotal = breakdown.total_usd_k ?? (sumOf(breakdown.suppliers, "value_usd_k") || null);
    const usdIntra = sumOf(breakdown.suppliers.filter(isIntra), "value_usd_k");

    // تناژ فقط وقتی معتبره که یا گزارش خودش کل رو داده، یا همه‌ی ردیف‌ها تناژ دارن.
    const allHaveTons = breakdown.suppliers.every((sp) => sp.tons != null);
    const tonsTotal = breakdown.total_tons ?? (allHaveTons ? sumOf(breakdown.suppliers, "tons") : null);
    const tonsIntra = tonsTotal != null && breakdown.suppliers.every((sp) => sp.tons != null)
      ? sumOf(breakdown.suppliers.filter(isIntra), "tons")
      : null;

    if (usdTotal) {
      totalUsdK += usdTotal;
      intraUsdK += usdIntra;
    }
    if (tonsTotal != null && tonsIntra != null) {
      membersWithTons += 1;
      totalTons += tonsTotal;
      intraTons += tonsIntra;
    }

    // مبنای سهم: ارزش اگه داریم، وگرنه تناژ (گزارش‌ها فقط تناژ دارن)
    const useUsd = !!usdTotal;
    const topExternal = [...breakdown.suppliers]
      .filter((sp) => !memberSet.has(sp.country))
      .sort((a, b) => (useUsd ? (b.value_usd_k || 0) - (a.value_usd_k || 0) : (b.tons || 0) - (a.tons || 0)))[0];

    return {
      country: member,
      hasData: true,
      source: breakdown.source,
      year: breakdown.year,
      note: breakdown.note || null,
      total_usd_k: usdTotal || null,
      total_tons: tonsTotal,
      intra_usd_k: usdIntra || null,
      intra_share_pct: useUsd
        ? round1((usdIntra / usdTotal) * 100)
        : tonsTotal && tonsIntra != null
          ? round1((tonsIntra / tonsTotal) * 100)
          : null,
      top_external_supplier: topExternal
        ? { country: topExternal.country, share_pct: topExternal.share_pct }
        : null,
    };
  });

  return {
    union_id: unionId,
    members_total: union.members.length,
    members_with_data: membersWithData,
    members_with_tons: membersWithTons,
    total_usd_k: totalUsdK || null,
    intra_usd_k: intraUsdK || null,
    intra_share_pct: totalUsdK ? round1((intraUsdK / totalUsdK) * 100) : null,
    total_tons: membersWithTons ? totalTons : null,
    intra_tons: membersWithTons ? intraTons : null,
    intra_tons_share_pct: membersWithTons && totalTons ? round1((intraTons / totalTons) * 100) : null,
    member_rows: memberRows,
  };
}

export function getCountryProfile(country) {
  const profiles = readJsonSafe(path.join(DATA_DIR, "country_profiles.json"), {});
  return profiles[country] || null;
}

// «تحلیل جامع بازار صادرات» (data/market_analysis.json؛ scripts/ingest_market_analysis.py): فقط سطح بازار، بدون فروش/هزینه‌ی شرکت.
export function getMarketAnalysis(country) {
  const ma = readJsonSafe(path.join(DATA_DIR, "market_analysis.json"), null);
  if (!ma?.countries) return null;
  const c = ma.countries[country];
  return c ? { ...c, source: ma.source, periods: ma.periods, version: ma.version } : null;
}

// برای «زنده‌سازی» گزارش‌های هوشمند: جدیدترین قیمت واقعی این کشور رو از
// price_history.json برمی‌گردونه (همیشه تازه، چون هر بار از روی داده‌ی فعلی
// محاسبه می‌شه، نه یک عدد ثابت که موقع ساخت گزارش ذخیره شده باشه).
export function getLatestPricesForCountry(country) {
  const rows = getFlatPriceRecords().filter((r) => r.country_fa === country && r.value != null);
  const newestFirst = [...rows].reverse();
  const seen = new Set();
  const latest = [];
  for (const r of newestFirst) {
    const key = `${r.product}|${r.price_type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    latest.push(r);
  }
  return latest;
}
