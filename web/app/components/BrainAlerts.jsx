"use client";

import { useEffect, useState } from "react";

// هشدار ناهمخوانی روی داشبورد؛ فقط برای مدیر مغز و فقط وقتی هشدار باز هست (برای بقیه API پاسخ ۴۰۳ می‌دهد و چیزی دیده نمی‌شود).
const fa = (v) => (typeof v === "number" ? v.toLocaleString("fa-IR", { maximumFractionDigits: 2 }) : v);
const SHOWN = 3;

export default function BrainAlerts() {
  const [items, setItems] = useState([]);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/brain/queue?alerts=1", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => j && setItems(j.alerts || [])).catch(() => {});
  }, []);

  async function done(id) {
    setBusy(id); setError("");
    try {
      const r = await fetch("/api/brain/queue", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "resolve", id, decision: "dismiss" }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "ثبت نشد");
      setItems((x) => x.filter((i) => i.id !== id));
    } catch (e) { setError(e.message); }
    setBusy(null);
  }

  if (!items.length) return null;
  return (
    <section className="card border-warning p-5">
      <h2 className="text-base font-bold">ناهمخوانی در داده‌ها <span className="ms-1 rounded-full bg-warning-soft px-2 py-0.5 text-xs text-warning">{fa(items.length)}</span></h2>
      <ul className="mt-3 divide-y divide-border">
        {(all ? items : items.slice(0, SHOWN)).map((q) => (
          <li key={q.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
            <div className="min-w-0 flex-1 text-sm leading-7">
              <b>{q.subject}</b>: {q.members.map((m) => `${m.metric} ${fa(m.value)} ${m.unit || ""}`).join(" در برابر ")}
              <p className="text-xs leading-6 text-text-muted">{q.label}</p>
            </div>
            <button type="button" disabled={busy === q.id} onClick={() => done(q.id)} className="shrink-0 cursor-pointer rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-canvas disabled:opacity-50">بررسی شد</button>
          </li>
        ))}
      </ul>
      {error && <p className="text-xs text-danger">{error}</p>}
      {items.length > SHOWN && <button type="button" onClick={() => setAll(!all)} className="mt-1 cursor-pointer text-xs text-primary-hover hover:underline">{all ? "نمایش کمتر" : `نمایش همه (${fa(items.length)})`}</button>}
    </section>
  );
}
