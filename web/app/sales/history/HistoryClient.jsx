"use client";

import { useEffect, useRef, useState } from "react";
import PageHeader from "../../components/PageHeader";
import { Delta, SalesNav, fa, fdate } from "../salesUi";
import { CountryTrendChart, YearTrendChart } from "./HistoryCharts";

const colLabel = (c, curYear) => {
  const [y, src] = c.split("|");
  return `${fa(+y, 0).replace(/٬/g, "")}${src === "current" ? " (گزارش امسال)" : +y === curYear ? " (فهرست قدیم)" : ""}`;
};

function Issues({ title, items, tone = "warning" }) {
  if (!items?.length) return null;
  const cls = tone === "danger" ? "border-danger bg-danger-soft text-danger" : "border-warning bg-warning-soft text-text";
  return (
    <div className={`rounded-lg border p-3 text-xs leading-6 ${cls}`}>
      <b>{fa(items.length)} {title}</b>
      <ul className="mt-1 list-disc ps-5">{items.slice(0, 15).map((e, i) => <li key={i}>{e.row ? `ردیف ${fa(e.row)}: ` : ""}{e.message || String(e)}</li>)}</ul>
      {items.length > 15 && <div className="mt-1">… و {fa(items.length - 15)} مورد دیگر</div>}
    </div>
  );
}

function Stats({ s }) {
  if (!s) return null;
  return (
    <div className="rounded-lg bg-canvas p-3 text-sm leading-7">
      از <b>{fa(s.total)}</b> ردیف سفارش، <b>{fa(s.rows)}</b> سفارش قطعی (دارای عدد در Reg. Id) حساب شد؛ {fa(s.not_firm)} ردیف بدون Reg. Id (یا کنسل) بیرون ماند،
      {" "}{fa(s.duplicates)} ردیف با شماره‌ی فاکتور تکراری حذف شد{s.no_tons ? `، ${fa(s.no_tons)} سفارش قطعی تناژ عددی نداشت` : ""}.
      {s.combined_tons > 0 && <span className="text-text-muted"> ({fa(s.combined_tons)} ردیف چند محموله داشت و تناژشان جمع شد.)</span>}
    </div>
  );
}

function YearTable({ c }) {
  const cut = c.cutoff ? fdate(`${c.cur_year}-${c.cutoff}`).replace(/^[^/]+\//, "") : "";
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-text-muted">
            <th className="py-2 text-start">سال میلادی</th>
            <th className="py-2 text-end">سفارش قطعی</th>
            <th className="py-2 text-end">تناژ کل</th>
            <th className="py-2 text-end">تغییر</th>
            <th className="py-2 text-end">تناژ تا همین روز سال ({cut})</th>
            <th className="py-2 text-end">تغییر هم‌دوره</th>
            <th className="py-2 text-end">کشورها</th>
          </tr>
        </thead>
        <tbody>
          {c.years.map((y) => (
            <tr key={`${y.year}${y.source}`} className={`border-b border-border last:border-0 ${y.source === "current" ? "bg-primary-soft font-semibold" : ""}`}>
              <td className="py-2">{colLabel(`${y.year}|${y.source}`, c.cur_year)}</td>
              <td className="py-2 text-end">{fa(y.orders)}</td>
              <td className="py-2 text-end">{fa(y.tons, 1)}</td>
              <td className="py-2 text-end"><Delta pct={y.change_pct} /></td>
              <td className="py-2 text-end">{fa(y.ytd_tons, 1)}</td>
              <td className="py-2 text-end"><Delta pct={y.ytd_change_pct} /></td>
              <td className="py-2 text-end">{fa(y.countries)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Pivot({ title, rows, columns, curYear }) {
  if (!rows?.length) return null;
  return (
    <section className="card p-5">
      <h2 className="mb-3 text-sm font-bold">{title} (تن)</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border text-text-muted">
              <th className="py-2 text-start">نام</th>
              {columns.map((col) => <th key={col} className="py-2 text-end whitespace-nowrap px-1">{colLabel(col, curYear)}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className="border-b border-border last:border-0">
                <td className="py-1.5">{r.name}</td>
                {columns.map((col) => <td key={col} className="py-1.5 text-end px-1">{r.by[col] ? fa(r.by[col], 0) : "—"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function UploadPanel({ onSaved, hasHistory }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");

  async function send(save) {
    const f = fileRef.current?.files?.[0];
    if (!f) { setError("اول فایل اکسل را انتخاب کنید."); return; }
    setBusy(true); setError("");
    const fd = new FormData();
    fd.set("file", f);
    if (save) fd.set("save", "1");
    try {
      const res = await fetch("/api/sales/history", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) { setError(data.error || "خطا"); setPreview(null); }
      else if (data.saved) { setPreview(null); fileRef.current.value = ""; onSaved(); }
      else setPreview(data.preview);
    } catch (e) {
      setError(`ارتباط با سرور برقرار نشد: ${e.message}`);
    } finally { setBusy(false); }
  }

  return (
    <section className="card p-5">
      <h2 className="mb-1 text-sm font-bold">بارگذاری فهرست سفارش‌های سال‌های قبل (Indicator List)</h2>
      <p className="mb-3 text-xs leading-6 text-text-muted">
        فقط ردیف‌هایی که در ستون Reg. Id عدد دارند سفارش قطعی حساب می‌شوند؛ شماره‌ی فاکتور تکراری یک بار شمرده می‌شود. نام خریدار ذخیره نمی‌شود.
        {hasHistory && " بارگذاری تازه جایگزین فایل قبلی می‌شود."}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="flex-1 text-xs text-text-muted">
          فایل (.xlsx)
          <input ref={fileRef} type="file" accept=".xlsx" onChange={() => setPreview(null)} className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm" />
        </label>
        <button type="button" disabled={busy} onClick={() => send(false)} className="rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-50 cursor-pointer">
          {busy ? "…" : "پیش‌نمایش"}
        </button>
      </div>
      {error && <div className="mt-3 rounded-lg border border-danger bg-danger-soft px-3 py-2 text-sm text-danger">{error}</div>}
      {preview && (
        <div className="mt-4 space-y-3">
          <Stats s={preview.stats} />
          <YearTable c={preview.comparison} />
          <Issues title="خطا (حساب نمی‌شوند)" items={preview.errors} tone="danger" />
          <Issues title="اصلاح خودکار / هشدار" items={preview.warnings} />
          <button type="button" disabled={busy} onClick={() => send(true)} className="rounded-lg bg-success px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50 cursor-pointer">
            تأیید و ذخیره
          </button>
        </div>
      )}
    </section>
  );
}

export default function HistoryClient() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const load = () => fetch("/api/sales/history", { cache: "no-store" }).then((r) => r.json()).then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const c = data?.comparison;

  return (
    <div className="space-y-6">
      <PageHeader breadcrumb={[{ label: "پلتفرم جامع بازرگانی", href: "/sales" }, { label: "مقایسه با سال‌های قبل" }]} title="مقایسه‌ی سالانه‌ی فروش" />
      <SalesNav active="/sales/history" />
      {error && <div className="rounded-lg border border-danger bg-danger-soft px-3 py-2 text-sm text-danger">{error}</div>}
      {data?.storage_problem && <div className="rounded-lg border border-warning bg-warning-soft px-3 py-2 text-sm">{data.storage_problem}</div>}
      {c && (
        <>
          <section className="card p-5 space-y-3">
            <h2 className="text-sm font-bold">تناژ سفارش‌های قطعی به تفکیک سال</h2>
            <p className="text-xs leading-6 text-text-muted">
              سال‌های قبل از «فهرست قدیم» ({data.history.filename}، بارگذاری {fdate(data.history.uploaded_at)}) با قاعده‌ی Reg. Id؛ سال جاری از «گزارش فروش امسال» با قاعده‌ی
              «فقط سفارش دارای پرداخت». ستون «تا همین روز سال» برای مقایسه‌ی منصفانه‌ی سال نیمه‌تمام است.
            </p>
            <YearTable c={c} />
          </section>
          <YearTrendChart c={c} />
          <CountryTrendChart c={c} />
          <Pivot title="کشورهای اصلی به تفکیک سال" rows={c.countries} columns={c.columns} curYear={c.cur_year} />
          <Pivot title="گرید به تفکیک سال" rows={c.grades} columns={c.columns} curYear={c.cur_year} />
        </>
      )}
      {data && <UploadPanel onSaved={load} hasHistory={!!data.history} />}
    </div>
  );
}
