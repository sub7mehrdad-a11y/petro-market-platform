"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { jalaliFa } from "@/lib/dateFormat";

// بخش «گزارش‌های محرمانه» در آرشیو. فقط نقش بازرگانی API را می‌بیند؛ برای بقیه ۴۰۳ می‌آید و این بخش اصلاً نشان داده نمی‌شود.
// فایل‌ها فقط روی دیسک سرور می‌مانند (مخزن گیت عمومی است).
const faNum = (n) => Number(n).toLocaleString("fa-IR", { maximumFractionDigits: 2 });
function CheckNote({ check }) {
  if (!check) return null;
  if (!check.conflicts.length) return <p className="mt-0.5 text-xs text-text-muted">{check.figures ? `${faNum(check.figures)} عدد با داده‌ی پلتفرم مقایسه شد؛ ناهمخوانی دیده نشد.` : "عدد روشنی برای مقایسه‌ی خودکار پیدا نشد."}</p>;
  return (
    <details open className="mt-2 rounded-lg border border-warning bg-warning-soft px-3 py-2 text-xs leading-6">
      <summary className="cursor-pointer font-medium text-warning">{faNum(check.conflicts.length)} عدد با داده‌ی پلتفرم نمی‌خواند</summary>
      <ul className="mt-1 space-y-1">
        {check.conflicts.map((c, i) => (
          <li key={i}><b>{c.country}</b>، {c.label}{c.year ? ` ${String(c.year).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d])}` : ""}: گزارش {faNum(c.value)} {c.unit}، پلتفرم {faNum(c.known_value)} {c.unit} ({c.known_source})<span className="block text-text-muted">«{c.quote}»</span></li>
        ))}
      </ul>
    </details>
  );
}
const sizeFa = (b) => (b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`);

export default function PrivateReportsSection() {
  const [reports, setReports] = useState(null); // null = نامشخص/بدون دسترسی
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ title: "", subtitle: "" });
  const [files, setFiles] = useState({ html: null, docx: null, map: null });

  async function load() {
    try {
      const res = await fetch("/api/private-reports", { cache: "no-store" });
      setReports(res.ok ? await res.json() : null);
    } catch {
      setReports(null);
    }
  }
  useEffect(() => {
    load();
  }, []);

  async function upload(e) {
    e.preventDefault();
    setError("");
    if (!files.html) return setError("فایل HTML گزارش را انتخاب کنید.");
    if (!form.title.trim()) return setError("عنوان لازم است.");
    setBusy(true);
    const fd = new FormData();
    fd.append("title", form.title);
    fd.append("subtitle", form.subtitle);
    for (const [k, f] of Object.entries(files)) if (f) fd.append(k, f);
    const res = await fetch("/api/private-reports", { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error || "بارگذاری ناموفق بود.");
    setForm({ title: "", subtitle: "" });
    setFiles({ html: null, docx: null, map: null });
    setOpen(false);
    load();
  }

  async function remove(r) {
    if (!window.confirm(`«${r.title}» برای همیشه از سرور حذف شود؟`)) return;
    await fetch(`/api/private-reports/${r.id}`, { method: "DELETE" });
    load();
  }

  if (reports === null) return null;

  const fileInput = (k, label, accept) => (
    <div>
      <label className="block text-sm text-text mb-1">{label}</label>
      <input type="file" accept={accept} onChange={(e) => setFiles({ ...files, [k]: e.target.files?.[0] || null })} className="w-full text-sm" />
    </div>
  );

  return (
    <section className="card p-5 border-warning">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h2 className="text-lg font-bold">گزارش‌های محرمانه <span className="ms-2 rounded-full bg-warning-soft px-2 py-0.5 text-xs text-warning">فقط بازرگانی</span></h2>
          <p className="text-xs text-text-muted mt-1">این گزارش‌ها اعداد فروش، قیمت واقعی یا هزینه‌ی تمام‌شده دارند و فقط روی دیسک سرور نگه‌داری می‌شوند؛ در گیت نمی‌روند.</p>
        </div>
        <button type="button" onClick={() => setOpen(!open)} className="border border-primary text-primary-hover text-sm font-medium rounded-lg px-4 py-2 hover:bg-primary-soft">
          {open ? "بستن" : "بارگذاری گزارش محرمانه"}
        </button>
      </div>

      {open && (
        <form onSubmit={upload} className="grid gap-3 sm:grid-cols-2 mb-4 border border-border rounded-lg p-4">
          <div className="sm:col-span-2">
            <label className="block text-sm text-text mb-1">عنوان</label>
            <input className="w-full border border-border rounded-md px-3 py-2 text-sm" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-sm text-text mb-1">توضیح کوتاه (اختیاری)</label>
            <input className="w-full border border-border rounded-md px-3 py-2 text-sm" value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })} />
          </div>
          {fileInput("html", "گزارش HTML (لازم)", ".html,.htm")}
          {fileInput("docx", "نسخه‌ی Word (اختیاری)", ".docx")}
          {fileInput("map", "نقشه‌ی تعاملی جدا (اختیاری)", ".html,.htm")}
          {error && <p className="sm:col-span-2 text-sm text-danger">{error}</p>}
          <div className="sm:col-span-2">
            <button disabled={busy} className="bg-primary text-white text-sm font-medium rounded-lg px-4 py-2 disabled:opacity-60">{busy ? "در حال بارگذاری…" : "ذخیره روی سرور"}</button>
          </div>
        </form>
      )}

      {reports.length === 0 ? (
        <p className="text-sm text-text-muted">هنوز گزارش محرمانه‌ای ذخیره نشده است.</p>
      ) : (
        <ul className="divide-y divide-border">
          {reports.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <Link href={`/private-reports/${r.id}`} className="font-medium text-primary-hover hover:underline">{r.title}</Link>
                <p className="text-xs text-text-muted mt-0.5">
                  {r.subtitle ? `${r.subtitle} · ` : ""}بارگذاری {jalaliFa(r.uploaded_at)} · {Object.entries(r.files).map(([k, s]) => `${{ html: "HTML", docx: "Word", map: "نقشه" }[k]} ${sizeFa(s)}`).join("، ")}
                </p>
                <CheckNote check={r.check} />
              </div>
              <div className="flex gap-2 shrink-0">
                <Link href={`/private-reports/${r.id}`} className="text-sm border border-border rounded-lg px-3 py-1.5 hover:bg-canvas">مشاهده</Link>
                {r.files.docx && <a href={`/api/private-reports/${r.id}?file=docx`} className="text-sm border border-border rounded-lg px-3 py-1.5 hover:bg-canvas">Word</a>}
                <button type="button" onClick={() => remove(r)} className="text-sm border border-border rounded-lg px-3 py-1.5 text-danger hover:bg-canvas">حذف</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
