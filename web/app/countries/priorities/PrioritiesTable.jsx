"use client";

import Link from "next/link";
import { useState } from "react";

const n = (v, d = 0) => (v == null ? "—" : v.toLocaleString("fa-IR", { maximumFractionDigits: d }));
const PAGE = 20;

// یک جمله‌ی کوتاه «چرا»: دو مؤلفه‌ی قوی و ضعیف‌ترین مؤلفه
const GOOD = { size: "بازار بزرگ", proximity: "نزدیک‌تر از تأمین‌کنندگان فعلی", tariff: "تعرفه‌ی پایین یا توافق تجاری", growth: "واردات رو به رشد", price: "ارزش واحد بالا" };
const BAD = { size: "بازار کوچک", proximity: "دور از ایران", tariff: "تعرفه‌ی بالا", growth: "رشد کند یا منفی", price: "ارزش واحد پایین" };
function reason(r) {
  const s = Object.entries(r.components).sort((a, b) => b[1] - a[1]);
  const good = s.filter(([k, v]) => v >= 0.6 && (k !== "proximity" || r.distance_km < (r.avg_supplier_distance_km ?? 0))).slice(0, 3).map(([k]) => GOOD[k]);
  const [k, v] = s[s.length - 1];
  return { good, bad: v < 0.35 ? BAD[k] : null };
}

export default function PrioritiesTable({ rows }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(false);
  const q = query.trim().toLowerCase();
  const list = rows.filter((r) => (!open || !r.factors.length) && (!q || r.country.includes(q) || r.name_en?.toLowerCase().includes(q)));
  const shown = all || q ? list : list.slice(0, PAGE);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <input type="search" aria-label="جست‌وجوی کشور" placeholder="جست‌وجوی کشور…" value={query} onChange={(e) => setQuery(e.target.value)} className="input" />
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
          پنهان‌کردن کشورهای دارای ریسک تحریم و صادرکننده‌های خالص
        </label>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[900px] text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-text-muted">
              {["رتبه", "کشور", "امتیاز", "واردات (تن)", "مصرف برآوردی (تن)", "فاصله (کیلومتر)", "تعرفه", "رشد سالانه", "شرکت در بانک", "چرا"].map((h) => <th key={h} scope="col" className="px-3 py-3 text-start font-medium">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const why = reason(r);
              return (
                <tr key={r.country} className="border-b border-border align-top last:border-0">
                  <td className="whitespace-nowrap px-3 py-3"><b>{n(r.rank)}</b><div className="text-[11px] text-text-muted">بازه {n(r.rank_lo)} تا {n(r.rank_hi)}</div></td>
                  <td className="px-3 py-3">
                    <Link href={`/countries/${encodeURIComponent(r.country)}`} className="font-bold text-primary-hover hover:underline">{r.country}</Link>
                    {r.factors.map((f) => <div key={f} className="text-[11px] text-warning">{f === "restricted" ? "ریسک تحریم و بانکی" : "صادرکننده‌ی خالص"}</div>)}
                  </td>
                  <td className="px-3 py-3 font-semibold">{n(r.score, 1)}</td>
                  <td className="px-3 py-3">{n(r.import_tons)}{r.iran_export_tons >= 1 && <div className="text-[11px] text-text-muted">از ایران {n(r.iran_export_tons)} (گمرک ایران، ۱۰ ماهه‌ی ۱۴۰۴)</div>}</td>
                  <td className="px-3 py-3">{n(r.est_consumption?.tons)}{r.est_consumption && <div className="text-[11px] text-text-muted">{n(r.est_consumption.lo)} تا {n(r.est_consumption.hi)}</div>}</td>
                  <td className="px-3 py-3">{n(r.distance_km)}{r.avg_supplier_distance_km != null && <div className="text-[11px] text-text-muted">تأمین‌کنندگان فعلی {n(r.avg_supplier_distance_km)}</div>}</td>
                  <td className="px-3 py-3">{r.avg_tariff_pct == null ? "—" : `${n(r.avg_tariff_pct, 1)}٪`}</td>
                  <td className="px-3 py-3">{r.growth_5y_pct == null ? "—" : <span dir="ltr">{n(r.growth_5y_pct)}٪</span>}</td>
                  <td className="px-3 py-3">{n(r.companies_in_bank)}</td>
                  <td className="min-w-48 px-3 py-3 text-xs leading-6">{why.good.join("، ")}{why.bad && <div className="text-text-muted">ضعف: {why.bad}</div>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!list.length && <p className="p-5 text-sm text-text-muted">کشوری با این جست‌وجو پیدا نشد. شاید گزارش اختصاصی دارد یا با گزینه‌ی بالا پنهان شده است.</p>}
      </div>
      {!q && list.length > PAGE && <button type="button" onClick={() => setAll(!all)} className="mt-3 cursor-pointer text-sm text-primary-hover hover:underline">{all ? "نمایش کمتر" : `نمایش همه (${n(list.length)})`}</button>}
    </>
  );
}
