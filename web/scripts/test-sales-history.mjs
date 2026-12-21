// تست «مقایسه‌ی سالانه‌ی فروش» (فهرست سفارش‌های سال‌های قبل، قالب Indicator List). همه‌ی داده ساختگی است.
// اجرا (از پوشه‌ی web): node --import ./scripts/alias-loader.mjs scripts/test-sales-history.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sales-hist-"));
process.env.SALES_STATE_DIR = tmp;
const H = await import("../lib/salesHistory.js");
const store = await import("../lib/salesHistoryStore.js");

// --- قطعه‌ها
assert.equal(H.parseYymmdd("191009"), "2019-10-09");
assert.equal(H.parseYymmdd("2107070"), "2021-07-07", "رقم هفتم اضافه");
assert.equal(H.parseYymmdd("251340"), null);
assert.deepEqual(H.parseTons("50+50"), { tons: 100, combined: true });
assert.deepEqual(H.parseTons("67,7"), { tons: 67.7, combined: false });
assert.deepEqual(H.parseTons("1-250\n2-250\n3-300"), { tons: 800, combined: true });
assert.deepEqual(H.parseTons("159.68 (120)"), { tons: 159.68, combined: false });
assert.deepEqual(H.parseTons(" 4 Ton- 500 Gr "), { tons: 4, combined: false });
assert.deepEqual(H.parseTons("20 Ton -25kg "), { tons: 20, combined: false });
assert.equal(H.parseTons(""), null);
assert.equal(H.isFirmRegId("2647964\n260693"), true);
assert.equal(H.isFirmRegId("**"), false);
assert.equal(H.isFirmRegId("Cancel 123456"), false);
assert.equal(H.invoiceKey("19039-M"), "19039M");
assert.equal(H.invoiceKey("No Num."), null);
assert.equal(H.invoiceKey({ richText: [{ text: "197" }, { text: "71" }] }), "19771");

// --- فایل ساختگی با سرتیتر تکراری، ردیف‌های غیرقطعی، فاکتور تکراری و تاریخ غلط
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet("Sheet1");
const header = ["Row", "Date", "Apli.No.", "PI Num.", "Contact Per.", "Country", "Quan.(MT)", "Buyer Name", "Others", "Inv. No.", "Reg. Id"];
ws.addRow([null, null, null, null, "Customer", null, null, null, "Page 1"]);
ws.addRow(header);
const rows = [
  ["1", "240110", "1 M", "1", "x", "Iraq", "100", "Buyer A", "Food G.", "500", "111111"],
  ["2", "240115", "2 S", "2", "x", "Afg", "50+50", "Buyer B", "Feed G", "501", "222222"],
  ["3", "240120", "3 S", "3", "x", "Russia", "30", "Buyer C", "Food G", "*", "**"], // قطعی نیست
  ["4", "240125", "4 S", "4", "x", "Iraq", "100", "Buyer A", "Food G.", "500", "333333"], // فاکتور تکراری
  ["5", "140201", "5 S", "5", "x", "Dubai", "20", "Buyer D", "Food G", "502", "444444"], // سال غلط → ۲۰۲۴
  ["6", "250105", "6 M", "6", "x", "UAE/Tanzania", "40", "Buyer E", "Industrial G", "503", "555555"],
  ["7", "250210", "7 M", "7", "x", "Iraq", "60", "Buyer A", "Food G.", "504", "Cancel"],
];
rows.slice(0, 3).forEach((r) => ws.addRow(r));
ws.addRow(header); // سرتیتر صفحه‌ی بعد
rows.slice(3).forEach((r) => ws.addRow(r));
const buf = Buffer.from(await wb.xlsx.writeBuffer());

const p = await H.parseIndicatorListXlsx(buf);
assert.equal(p.stats.total, 7);
assert.equal(p.stats.rows, 4, "۴ سفارش قطعی یکتا");
assert.equal(p.stats.not_firm, 2);
assert.equal(p.stats.duplicates, 1);
assert.ok(!JSON.stringify(p.rows).includes("Buyer"), "نام خریدار ذخیره نمی‌شود");
const dubai = p.rows.find((r) => r.tons === 20);
assert.equal(dubai.date, "2024-02-01", "سال غلط تاریخ با ردیف‌های کناری اصلاح شد");
assert.equal(dubai.country, "امارات");
assert.equal(p.rows.find((r) => r.tons === 40).country, "امارات", "مقصد ترکیبی ← اولین کشور");
assert.equal(p.rows.find((r) => r.tons === 100 && r.grade === "دامی").country, "افغانستان");

// --- مقایسه: ۲۰۲۴ و ۲۰۲۵ از فهرست، ۲۰۲۶ از گزارش امسال
const current = [{ date: "2026-01-20", country: "عراق", tons: 90, grade: "خوراکی" }, { date: "2026-03-01", country: "عراق", tons: 10, grade: "خوراکی" }];
const c = H.compareYears(p.rows, current, { today: "2026-03-05" });
assert.equal(c.cutoff, "03-01");
const y = (yr, src = "history") => c.years.find((x) => x.year === yr && x.source === src);
assert.equal(y(2024).tons, 220);
assert.equal(y(2024).ytd_tons, 220);
assert.equal(y(2025).tons, 40);
assert.equal(y(2025).change_pct, Math.round(((40 - 220) / 220) * 1000) / 10);
assert.equal(y(2026, "current").ytd_tons, 100);
assert.equal(y(2026, "current").ytd_change_pct, 150, "هم‌دوره در برابر ۲۰۲۵");
assert.equal(c.countries[0].name, "عراق");

// --- ذخیره روی دیسک (فقط پوشه‌ی موقت)
store.saveSalesHistory({ rows: p.rows, stats: p.stats, filename: "t.xlsx", uploadedBy: "t", rawBuffer: buf });
assert.equal(store.readSalesHistory().rows.length, 4);
assert.equal(store.deleteSalesHistory(), true);
assert.equal(store.readSalesHistory(), null);

fs.rmSync(tmp, { recursive: true, force: true });
console.log("✔ تست مقایسه‌ی سالانه‌ی فروش (Indicator List) گذشت");
