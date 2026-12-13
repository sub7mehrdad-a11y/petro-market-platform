"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import HtmlReportFrame from "../../components/HtmlReportFrame";

// نمایش یک گزارش محرمانه (فقط بازرگانی؛ proxy.js). محتوا از دیسک سرور می‌آید، نه از مخزن گیت.
export default function PrivateReportPage({ params }) {
  const { id } = use(params);
  const [state, setState] = useState({ loading: true, report: null });

  useEffect(() => {
    fetch("/api/private-reports", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => setState({ loading: false, report: list.find((x) => x.id === id) || null }))
      .catch(() => setState({ loading: false, report: null }));
  }, [id]);

  if (state.loading) return <p className="text-sm text-text-muted">در حال بارگذاری…</p>;
  const r = state.report;
  if (!r) {
    return (
      <div className="space-y-4">
        <Link href="/archive" className="text-sm text-text-muted hover:text-primary">← بایگانی گزارش‌ها</Link>
        <p className="text-sm text-text-muted">این گزارش پیدا نشد.</p>
      </div>
    );
  }
  const base = `/api/private-reports/${r.id}`;
  return (
    <div className="space-y-6">
      <Link href="/archive" className="text-sm text-text-muted hover:text-primary">← بایگانی گزارش‌ها</Link>
      <section className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold">{r.title}</h1>
            <p className="text-sm text-text-muted mt-1">
              <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs text-warning">{r.classification} · فقط بازرگانی</span>
              {r.subtitle ? ` ${r.subtitle}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {r.files.docx && <a href={`${base}?file=docx`} className="border border-primary text-primary-hover text-sm font-medium rounded-lg px-4 py-2.5 hover:bg-primary-soft">دانلود فایل Word</a>}
            {r.files.map && <a href={`${base}?file=map`} target="_blank" rel="noreferrer" className="border border-border text-sm font-medium rounded-lg px-4 py-2.5 hover:bg-canvas">نقشه در صفحه‌ی جدا</a>}
            <a href={`${base}?file=html&download=1`} className="bg-primary text-white text-sm font-medium rounded-lg px-4 py-2.5 hover:bg-primary-hover">دانلود نسخه‌ی HTML</a>
          </div>
        </div>
      </section>
      <HtmlReportFrame src={`${base}?file=html`} title={r.title} />
    </div>
  );
}
