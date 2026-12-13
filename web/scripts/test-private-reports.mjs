// آرشیو گزارش‌های محرمانه: ذخیره روی دیسک (نه گیت)، فهرست، خواندن، حذف، و ایمنی مسیر (path traversal).
//   node --import ./scripts/alias-loader.mjs scripts/test-private-reports.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "privrep-"));
process.env.PRIVATE_REPORTS_DIR = tmp;
const P = await import("../lib/privateReports.js");

assert.equal(P.privateStorageProblem(), null);
assert.deepEqual(P.listPrivateReports(), []);
assert.equal(P.getPrivateDir(), tmp);

// لازم‌ها
assert.throws(() => P.savePrivateReport({ title: "", files: { html: Buffer.from("x") } }), /عنوان/);
assert.throws(() => P.savePrivateReport({ title: "t", files: {} }), /HTML/);
assert.throws(() => P.savePrivateReport({ title: "t", files: { html: Buffer.from("x"), exe: Buffer.from("y") } }), /نامعتبر/);
assert.throws(() => P.savePrivateReport({ title: "t", files: { html: Buffer.alloc(P.MAX_FILE_BYTES + 1) } }), /مگابایت/);

// ذخیره و فهرست
const html = Buffer.from("<!doctype html><title>محرمانه</title><p>فروش ۱۸۰۰۰ تن</p>");
const r = P.savePrivateReport({ title: "تحلیل جامع", subtitle: "آذر ۱۴۰۵", files: { html, docx: Buffer.from("PK-docx") }, uploadedBy: "amini" });
assert.match(r.id, P.ID_RE);
assert.equal(r.classification, "محرمانه");
assert.deepEqual(r.files, { html: html.length, docx: 7 });
assert.equal(P.listPrivateReports().length, 1);
assert.equal(P.listPrivateReports()[0].uploaded_by, "amini");

// خواندن
const f = P.readPrivateFile(r.id, "html");
assert.equal(f.buffer.toString(), html.toString());
assert.match(f.contentType, /text\/html/);
assert.match(P.readPrivateFile(r.id, "docx").contentType, /wordprocessingml/);
assert.equal(P.readPrivateFile(r.id, "map"), null, "نقشه بارگذاری نشده");

// ایمنی مسیر
assert.equal(P.readPrivateFile("../index", "html"), null);
assert.equal(P.readPrivateFile("pr-../../x", "html"), null);
assert.equal(P.readPrivateFile(r.id, "../../etc"), null);
assert.equal(P.deletePrivateReport("../" + r.id), false);

// دو گزارش، ترتیب جدید به قدیم
const r2 = P.savePrivateReport({ title: "دوم", files: { html, map: html } });
assert.equal(P.listPrivateReports()[0].id, r2.id);
assert.ok(P.readPrivateFile(r2.id, "map"));

// حذف: فایل و فهرست هر دو
assert.equal(P.deletePrivateReport(r.id), true);
assert.equal(fs.existsSync(path.join(tmp, r.id)), false);
assert.equal(P.listPrivateReports().length, 1);
assert.equal(P.deletePrivateReport(r.id), false);

// هیچ‌چیز داخل مخزن نوشته نشد (فقط پوشه‌ی موقت)
assert.ok(tmp.startsWith(os.tmpdir()));
fs.rmSync(tmp, { recursive: true, force: true });
console.log("test-private-reports: ok");
