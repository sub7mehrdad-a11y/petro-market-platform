// تست جست‌وجوی سمت سرور (/api/search و /api/companies).
// اجرا (از پوشه‌ی web): node --import ./scripts/alias-loader.mjs scripts/test-site-search.mjs
import assert from "node:assert/strict";
const { searchCompanies, companyCountries, COMPANY_PAGE_SIZE } = await import("../lib/companySearch.js");
const { getSearchIndex, searchIndex, searchSnippet } = await import("../lib/searchIndex.js");
const { normalizeFa } = await import("../lib/normalizeFa.js");

const list = Array.from({ length: 60 }, (_, i) => ({ id: i, english_name: `Co ${i}`, country: i % 2 ? "عراق" : "کنیا", industry: i === 7 ? "Bakery" : "Feed", secret: "x" }));
assert.equal(searchCompanies({}, list).total, 60);
assert.equal(searchCompanies({}, list).items.length, COMPANY_PAGE_SIZE);
assert.equal(searchCompanies({ page: "2" }, list).items.length, 10);
assert.equal(searchCompanies({ page: "99" }, list).page, 2);
assert.equal(searchCompanies({ page: "-4" }, list).page, 0);
assert.equal(searchCompanies({ page: "abc" }, list).page, 0);
assert.deepEqual(searchCompanies({ query: " BAKERY " }, list).items.map((c) => c.id), [7]);
assert.equal(searchCompanies({ country: "عراق" }, list).total, 30);
assert.equal(searchCompanies({ query: "bakery", country: "کنیا" }, list).total, 0);
assert.ok(!("secret" in searchCompanies({}, list).items[1]), "فیلد اضافه نباید به مرورگر برود");
assert.equal(companyCountries(list).length, 2);

const index = getSearchIndex();
assert.equal(getSearchIndex(), index, "نمایه باید کش شود");
assert.ok(searchIndex(index, "كنيا").length > 0, "ك و ي عربی");
assert.equal(searchIndex(index, "").length, 0);
const long = "«الف»، ".repeat(300) + "ارمنستان " + "ب ".repeat(300);
assert.ok(normalizeFa(searchSnippet(long, "ارمنستان", 600)).includes("ارمنستان"));
assert.equal(searchSnippet("", "x"), "");
let hit = 0, all = 0;
for (const q of ["ارمنستان", "کرایه", "قیمت", "bakery"]) for (const it of searchIndex(index, q, 30)) {
  if (!normalizeFa(it.body).includes(q)) continue;
  all++; if (normalizeFa(searchSnippet(it.body, q)).includes(q)) hit++;
}
console.log(`تکه‌متن‌های شامل واژه: ${hit}/${all}`);
assert.ok(hit / all > 0.95);
console.log("✔ جست‌وجوی سمت سرور");
