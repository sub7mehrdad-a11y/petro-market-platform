// تست دانش مرجع، مدل مصرف از GDP و هشدارهای ناهمخوانی:  node --import ./scripts/alias-loader.mjs scripts/test-brain-alerts.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "brainal-"));
process.env.BRAIN_STATE_DIR = path.join(tmp, "state");
process.env.PRIVATE_REPORTS_DIR = path.join(tmp, "private");
delete process.env.OUTREACH_STATE_DIR;
const REAL = path.join(process.cwd(), "..", "data");
const json = (f) => JSON.parse(fs.readFileSync(path.join(REAL, f), "utf-8"));

const CM = await import("../lib/brain2/domain/baking-soda/consumptionModel.js");
const BT = await import("../lib/brain2/domain/baking-soda/countryBacktest.js");
const RS = await import("../lib/brain2/domain/baking-soda/reportScan.js");
const A = await import("../lib/brain2/domain/baking-soda/alerts.js");
const { htmlToText } = await import("../lib/htmlText.js");

// ---------------- مدل: پایتون و جاوااسکریپت یک جواب می‌دهند
const table = BT.loadCountryTable();
const py = json("brain/consumption_model.json");
const pts = CM.modelPoints(table, BT.indexboxCountries());
assert.deepEqual(pts.map((p) => p.country).sort(), py.points.map((p) => p.country).sort());
const m = CM.fitModel(pts);
assert.ok(Math.abs(m.a - py.a) < 1e-6 && Math.abs(m.b - py.b) < 1e-6, `${m.a},${m.b} ≠ ${py.a},${py.b}`);
const ptsI = CM.modelPoints(table, BT.indexboxCountries(), CM.MANUFACTURING);
assert.deepEqual(ptsI.map((p) => p.country).sort(), py.industry.points.map((p) => p.country).sort());
const mi = CM.fitModel(ptsI);
assert.ok(Math.abs(mi.a - py.industry.a) < 1e-6 && Math.abs(mi.b - py.industry.b) < 1e-6, "برآورد دوم: پایتون و جاوااسکریپت یکی‌اند");
assert.ok(py.estimates["مصر"].industry.lo < py.estimates["مصر"].industry.tons);
assert.ok(py.error.model_median_pct < py.error.baseline_median_pct, "مدل باید از حدس ساده بهتر باشد");
for (const c of ["آلمان", "چین", "ژاپن"]) assert.ok(!py.estimates[c], `${c}: خارج از دامنه‌ی مدل`);
assert.ok(py.estimates["مصر"].lo < py.estimates["مصر"].tons && py.estimates["عمان"]);
// بدون نشت: تغییر جواب خود کشور، سرنخ آن کشور را عوض نمی‌کند
const kw = table.find((r) => r.country === "کویت");
const h1 = BT.modelHint(kw, table);
assert.match(h1, /مدل GDP/);
assert.match(h1, /برآورد دوم از صنعت ساخت/);
assert.ok(!/undefined|NaN|null/.test(h1));
assert.ok(!/برآورد دوم/.test(BT.modelHint({ ...kw, indicators: { ...kw.indicators, manufacturing_per_capita_usd: null } }, table)), "بدون رقم صنعت: فقط برآورد اصلی");
assert.equal(BT.modelHint(kw, table.map((r) => (r === kw ? { ...r, truth: { ...r.truth, per_capita_kg: 99 } } : r))), h1);
assert.equal(CM.estimateConsumption(kw, table.slice(0, 3)), null, "نقطه‌ی کم: بدون برآورد");

// ---------------- خلاصه‌ی جامع
const digest = fs.readFileSync(path.join(REAL, "brain", "digest.md"), "utf-8");
assert.match(digest, /## ۱۱\. دانش مرجع/);
assert.match(digest, /## ۱۲\. برآورد مصرف/);
assert.match(digest, /- برآورد دوم: مصرف سرانه/);
assert.match(digest, /۴٬۹۹۳/);

// ---------------- خواندن عدد از متن گزارش
const names = ["عراق", "عمان", "کویت", "ترکیه", "مالی", "آلمان"];
const ex = (t, d = null) => RS.extractFigures(`جوش شیرین\n${t}`, { countryNames: names, defaultCountry: d }).map((f) => [f.country, f.metric, f.value, f.year]);
assert.deepEqual(ex("حجم واردات عراق در سال ۲۰۲۵ برابر ۲۱٬۰۰۰ تن بود"), [["عراق", "imports_tons", 21000, 2025]]);
assert.deepEqual(ex("واردات عراق ۴۲٫۵ هزار تن است"), [["عراق", "imports_tons", 42500, null]]);
assert.deepEqual(ex("واردات: 100 تن (2021)، 200 تن (2022)", "کویت"), [["کویت", "imports_tons", 100, 2021], ["کویت", "imports_tons", 200, 2022]]);
assert.deepEqual(ex("مصرف سرانه کویت حدود ۳۳۰ گرم است"), [["کویت", "per_capita_kg", 0.33, null]]);
assert.deepEqual(ex("واردات آلمان ۵۰۰ تن بود"), [["آلمان", "imports_tons", 500, null]], "«مالی» و «عمان» داخل نام دیگر نیست");
for (const t of ["واردات عراق از ترکیه ۶۷۱۵ تن بود", "واردات ثبت شده از کویت ۱۰۷۰ تن بود", "مصرف عراق ۳۰۰۰ تا ۴۰۰۰ تن است", "مصرف هر جلسه‌ی دیالیز در عراق ۲۴۰ تن در سال", "ظرفیت واردات عراق ۹۰۰ تن است", "امسال ۵۰۰ تن بود", "واردات انگلستان با ۱۰۷۲ تن در عراق", "مصرف گندم عراق ۵ میلیون تن است"]) assert.deepEqual(ex(t), [], t);
assert.deepEqual(RS.extractFigures("واردات عراق ۵۰۰ تن سیمان بود", { countryNames: names }), [], "گزارش غیر جوش شیرین");

// ---------------- مقایسه
const known = { عراق: { imports_tons: [{ value: 21000, year: 2025, source: "پروفایل" }, { value: 6995, year: 2025, source: "TM" }] } };
const cmp = (value, year) => RS.compareFigures([{ country: "عراق", metric: "imports_tons", value, year, quote: "" }], known).length;
assert.equal(cmp(20000, 2025), 0);
assert.equal(cmp(7100, 2025), 0, "با یکی از منابع می‌خواند");
assert.equal(cmp(40000, 2025), 1);
assert.equal(cmp(9000, 2021), 0, "سال قدیمی مقایسه نمی‌شود");
assert.equal(cmp(30000, 2026), 0);
assert.equal(cmp(60000, 2026), 1, "جهش سال تازه");
assert.equal(cmp(60000, null), 1);

// ---------------- هشدارها روی داده‌ی واقعی
assert.deepEqual(A.reportAlerts().map((a) => a.label), [], "گزارش‌های فعلی با پلتفرم هم‌خوان‌اند (هشدار نابجا نداریم)");
const ta = A.tableAlerts();
assert.ok(ta.some((a) => a.group === "gdp_outlier" && a.subject === "تانزانیا"));
assert.ok(ta.every((a) => a.members.length === 2 && a.spread > 1));

// ---------------- جهش
const c = (value, at, extra = {}) => ({ subject: "عراق", metric: "total_import_volume", value, unit: "تن", period: "2025", natural_key: "k", recorded_from: at, ...extra });
const J = (rows, now = "2026-12-25T00:00:00Z") => A.jumpAlerts(rows, () => "profile:عراق", new Date(now));
assert.equal(J([c(10000, "2026-11-01T00:00:00Z"), c(21000, "2026-12-20T00:00:00Z")]).length, 1);
assert.equal(J([c(10000, "2026-11-01T00:00:00Z"), c(11000, "2026-12-20T00:00:00Z")]).length, 0);
assert.equal(J([c(10000, "2026-01-01T00:00:00Z"), c(21000, "2026-02-01T00:00:00Z"), c(21000, "2026-12-20T00:00:00Z")]).length, 0, "بازنویسی اعتماد، جهش قدیمی را زنده نمی‌کند");
assert.equal(J([c(10000, "2026-12-20T00:00:00Z", { period: "2024" }), c(21000, "2026-12-20T00:00:00Z")]).length, 0, "دو سال از یک ثبت");

const twin = { metric: "real_trade_stats.imports_tons", natural_key: "k2" };
assert.equal(J([c(10000, "2026-11-01T00:00:00Z"), c(21000, "2026-12-20T00:00:00Z"), c(10000, "2026-11-01T00:00:00Z", twin), c(21000, "2026-12-20T00:00:00Z", twin)]).length, 1, "یک جهش با دو نام سنجه، یک هشدار");

// ---------------- چرخه، صف و تصمیم
const T = await import("../lib/brain2/memoryAuto.js");
const AL = await import("../lib/brain2/knowledge/alerts.js");
const Q = await import("../lib/brain2/knowledge/queue.js");
const M = await import("../lib/brain2/memory.js");
const now = new Date("2026-12-25T12:00:00Z");
const t1 = T.memoryTick({ now });
assert.ok(!t1.error, t1.error);
assert.equal(t1.alerts.found, ta.length);
assert.equal(t1.alerts.queue.new, ta.length);
assert.ok(M.queryClaims({ subject: "آلمان", metric: "per_capita_kg" }).length === 1, "سرانه با نام کشور ثبت می‌شود");
assert.equal(M.queryClaims({ subject: "0", metric: "per_capita_kg" }).length, 0);
const first = AL.openAlerts({ now })[0];
assert.equal(Q.resolveItem(M.loadIndex(), { id: first.id, decision: "both_valid", by: "t" }).ok, false);
assert.equal(Q.resolveItem(M.loadIndex(), { id: first.id, decision: "dismiss", by: "t" }).ok, true);
T.memoryTick({ now: new Date("2026-12-25T18:00:00Z") });
assert.equal(AL.openAlerts({ now }).length, ta.length - 1, "بررسی‌شده برنمی‌گردد و بقیه با چرخه‌ی دانش بسته نمی‌شوند");

// ---------------- گزارش محرمانه
const PR = await import("../lib/privateReports.js");
const rec = PR.savePrivateReport({ title: "گزارش عراق", files: { html: Buffer.from("<p>جوش شیرین</p><p>حجم واردات عراق در سال ۲۰۲۵ برابر ۹۰٬۰۰۰ تن بود.</p>") } });
assert.equal(rec.check.conflicts.length, 1);
assert.equal(rec.check.conflicts[0].value, 90000);
assert.ok(!fs.readFileSync(path.join(process.env.BRAIN_STATE_DIR, "queue.jsonl"), "utf-8").includes("90000"), "گزارش محرمانه وارد حافظه‌ی مغز نمی‌شود");

// ---------------- متن کامل گزارش‌ها در نمایه
const SI = await import("../lib/searchIndex.js");
const items = SI.getSearchIndex();
const ph = items.find((i) => i.id === "report:report-گزارش_بیکربنات_دارویی_و_دیالیز_ایران_و_منطقه");
assert.ok(ph.body.length > 15000, `طول متن: ${ph.body.length}`);
assert.ok(!/<|function ?\(/.test(ph.body.slice(0, 5000)));
const q = "بیماران همودیالیز روسیه و نیاز گرید دارویی";
assert.ok(SI.searchIndex(items, q, 6).some((i) => i.type === "report" && /دارویی|دیالیز/.test(i.title)));
assert.match(SI.relevantPassage(ph.body, q, 1800), /روسیه/);
assert.equal(SI.searchIndex(items, "مصرف سالانه جوش شیرین مصر برآورد", 30).filter((i) => i.id === "estimate:مصر").length, 1); // جست‌وجوی سایت ۳۰ نتیجه می‌دهد؛ دقت پاسخ مغز با retrieve پایین‌تر سنجیده می‌شود
const top = (x, k = 3) => SI.retrieve(items, x, k).map((i) => i.id);
assert.ok(top("مصر را هنوز پژوهش نکرده‌ایم. مصرف سالانه‌ی جوش شیرین آن را چقدر حدس می‌زنی و چقدر مطمئنی؟").includes("estimate:مصر"));
assert.ok(top("بازار عمان چقدر است؟").includes("estimate:عمان"));
assert.ok(top("نیاز گرید دیالیز روسیه و عربستان چقدر است و روش محاسبه چه بود؟", 6).some((i) => /دیالیز|pharma|dialysis/.test(i)));
assert.equal(top("مصرف سالانه‌ی جوش شیرین مصر چقدر است؟", 8).filter((i) => i.startsWith("estimate:")).length, 1);
assert.ok(top("گزارش بعدی را برای کدام کشور تحقیق کنیم؟ اولویت تحقیق", 3).includes("research-queue"));
assert.deepEqual(SI.retrieve(items, "را از به", 5), []);
assert.ok(!items.some((i) => i.id === "estimate:کویت"), "کشور دارای گزارش، برآورد ندارد");
assert.equal(htmlToText("<tr><td>a</td><td>b&nbsp;c</td></tr><script>x</script>"), "a | b c");

fs.rmSync(tmp, { recursive: true, force: true });
console.log("OK: test-brain-alerts");
