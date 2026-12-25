"use client";

import { useState } from "react";
import CompanyTable from "../components/CompanyTable";
import PageHeader from "../components/PageHeader";
import Pagination from "../components/Pagination";
import useDebouncedFetch from "../components/useDebouncedFetch";

const PAGE_SIZE = 25;

export default function CompaniesClient({ initial, countries }) {
  const [query, setQuery] = useState("");
  const [country, setCountry] = useState("");
  const [page, setPage] = useState(0);

  // جست‌وجو و صفحه‌بندی روی سرور است؛ نمای اولیه (بدون فیلتر، صفحه‌ی اول) از قبل همراه صفحه آمده.
  // (فیلتر گرید/پتانسیل عمداً نیست: این دو فیلد در دادهٔ فعلی متن آزاد و ناهمگن‌اند.)
  const q = query.trim();
  const isInitial = !q && !country && page === 0;
  const { data, error, loading } = useDebouncedFetch(
    isInitial ? null : `/api/companies?${new URLSearchParams({ q, country, page: String(page) })}`
  );
  const view = isInitial ? initial : data || initial;

  return (
    <div>
      <PageHeader
        title="بانک شرکت‌ها"
        subtitle={`${initial.total.toLocaleString("fa-IR")} شرکت در سامانه · فهرست یکدست‌شده‌ی شرکت‌های هدف با صنعت، گرید هدف، پتانسیل خرید و راه تماس.`}
        breadcrumb={[{ label: "داشبورد", href: "/" }, { label: "بانک شرکت‌ها" }]}
      />

      <section className="card mb-5 p-5" aria-label="فیلترها">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-2 text-sm font-semibold">
            جست‌وجوی نام یا صنعت
            <input
              type="search"
              placeholder="جست‌وجوی نام یا صنعت"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setPage(0); }}
              className="input font-normal"
            />
          </label>
          <label className="flex flex-col gap-2 text-sm font-semibold">
            کشور
            <select value={country} onChange={(e) => { setCountry(e.target.value); setPage(0); }} className="input font-normal">
              <option value="">همه</option>
              {countries.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className="card p-5">
        <p className="mb-4 text-xs text-text-muted">
          {loading ? "در حال جست‌وجو…" : `${view.total.toLocaleString("fa-IR")} شرکت مطابق فیلتر فعلی`}
        </p>
        {error && <p role="alert" className="mb-4 rounded-lg border border-warning bg-warning-soft px-3 py-2 text-sm text-warning">{error}</p>}
        <div className={loading ? "opacity-60" : ""} aria-busy={loading}>
          <CompanyTable companies={view.items} />
        </div>
        {view.total > PAGE_SIZE && (
          <Pagination page={page} pageSize={PAGE_SIZE} total={view.total} onChange={setPage} label="شرکت" />
        )}
      </section>
    </div>
  );
}
