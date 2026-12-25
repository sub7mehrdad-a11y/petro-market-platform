import { getCompanies } from "./data";

export const COMPANY_PAGE_SIZE = 25;

// فقط فیلدهایی که CompanyTable نشان می‌دهد به مرورگر می‌رود.
const FIELDS = ["id", "country", "english_name", "arabic_name", "industry", "target_grade", "purchasing_potential", "address", "phone", "email", "website", "action_plan"];
const pick = (c) => Object.fromEntries(FIELDS.filter((f) => c[f]).map((f) => [f, c[f]]));

/** جست‌وجو/فیلتر/صفحه‌بندی بانک شرکت‌ها روی سرور؛ کل بانک هرگز یک‌جا به مرورگر فرستاده نمی‌شود. */
export function searchCompanies({ query = "", country = "", page = 0 } = {}, companies = getCompanies()) {
  const q = query.trim().toLowerCase();
  const found = companies.filter((c) => {
    if (country && c.country !== country) return false;
    return !q || [c.english_name, c.arabic_name, c.industry].some((v) => v?.toLowerCase().includes(q));
  });
  const lastPage = Math.max(0, Math.ceil(found.length / COMPANY_PAGE_SIZE) - 1);
  const p = Math.min(Math.max(0, Math.trunc(Number(page)) || 0), lastPage);
  return { total: found.length, page: p, items: found.slice(p * COMPANY_PAGE_SIZE, (p + 1) * COMPANY_PAGE_SIZE).map(pick) };
}

export function companyCountries(companies = getCompanies()) {
  return [...new Set(companies.map((c) => c.country).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), "fa"));
}
