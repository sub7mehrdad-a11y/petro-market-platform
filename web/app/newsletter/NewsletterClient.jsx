"use client";

import { useCallback, useEffect, useState } from "react";
import { jalaliFa } from "@/lib/dateFormat";

const fa = (n) => Number(n || 0).toLocaleString("fa-IR");
const time = (iso) => (iso ? `${jalaliFa(iso)}، ${new Date(iso).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" })}` : "—");
const BTN = "min-h-10 rounded-lg border border-border px-3 text-xs font-bold text-primary hover:bg-surface-soft disabled:opacity-50";

export default function NewsletterClient() {
  const [d, setD] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/newsletter");
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setD(j);
    } catch (e) { setMsg({ bad: true, text: e.message || "بارگذاری نشد." }); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);

  async function act(action, id, done) {
    setBusy(`${action}${id || ""}`); setConfirm(""); setMsg(null);
    try {
      const r = await fetch("/api/newsletter", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, id }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setMsg({ text: done });
      await load();
    } catch (e) { setMsg({ bad: true, text: e.message }); } finally { setBusy(""); }
  }

  if (!d) return <p className="text-sm text-text-muted">{msg ? msg.text : "در حال بارگذاری…"}</p>;
  const { status: s } = d;
  const active = d.members.filter((m) => m.status === "active");
  const weekly = active.filter((m) => m.weekly).length;
  const live = !s.problem && s.ok;
  return (
    <div className="space-y-6">
      {msg && <p role="status" className={`rounded-lg border px-3 py-2 text-sm ${msg.bad ? "border-danger bg-danger-soft text-danger" : "border-success bg-success-soft text-success"}`}>{msg.text}</p>}
      <section className="card p-5">
        <h2 className="mb-2 text-lg font-bold">وضعیت</h2>
        <p className={`text-sm font-bold ${live ? "text-success" : "text-danger"}`}>{s.problem || (s.ok ? `ربات روشن و وصل است (@${s.username})` : `ربات به تلگرام وصل نیست${s.error ? `: ${s.error}` : "."}`)}</p>
        <p className="mt-1 text-sm text-text-muted">{fa(active.length)} عضو فعال · {fa(weekly)} نفر خبرنامه‌ی هفتگی · {fa(active.filter((m) => m.daily).length)} نفر خبر روزانه</p>
      </section>

      <section className="card p-5">
        <h2 className="mb-1 text-lg font-bold">خبرنامه‌ی هفتگی</h2>
        <p className="mb-3 text-xs text-text-muted">هر شنبه ساعت ۹ خودکار فرستاده می‌شود. {d.pdf_date ? `فایل PDF آماده: ${jalaliFa(d.pdf_date)}` : "فایل PDF هنوز ساخته نشده؛ فقط متن فرستاده می‌شود."}</p>
        <div className="whitespace-pre-line rounded-xl bg-surface-soft p-4 text-sm leading-7" dangerouslySetInnerHTML={{ __html: d.preview }} />
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {confirm === "all"
            ? <><span className="text-sm font-bold">برای {fa(weekly)} نفر فرستاده شود؟</span><button type="button" className={BTN} onClick={() => act("send_all", null, "ارسال شروع شد؛ نتیجه در سابقه می‌آید.")}>بله، بفرست</button><button type="button" className={BTN} onClick={() => setConfirm("")}>انصراف</button></>
            : <button type="button" className={BTN} disabled={!live || !weekly || d.running || !!busy} onClick={() => setConfirm("all")}>{d.running ? "در حال ارسال…" : "ارسال فوری به همه"}</button>}
        </div>
      </section>

      <section className="card p-5">
        <h2 className="mb-3 text-lg font-bold">اعضا</h2>
        {!d.members.length && <p className="text-sm text-text-muted">هنوز کسی عضو نشده است.</p>}
        {d.members.length > 0 && <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="border-b border-border text-start text-xs text-text-muted">{["نام", "عضویت", "آخرین استفاده", "خبرنامه", "وضعیت", ""].map((h) => <th key={h} className="p-2 text-start">{h}</th>)}</tr></thead>
          <tbody>{d.members.map((m) => {
            const on = m.status === "active";
            return <tr key={m.id} className="border-b border-border">
              <td className="p-2 font-bold">{m.name}{m.username && <bdi className="block text-xs font-normal text-text-muted">@{m.username}</bdi>}</td>
              <td className="p-2">{jalaliFa(m.joined_at)}</td><td className="p-2">{time(m.last_seen)}</td>
              <td className="p-2">{[m.weekly && "هفتگی", m.daily && "روزانه"].filter(Boolean).join("، ") || "—"}</td>
              <td className={`p-2 font-bold ${on ? "text-success" : "text-danger"}`}>{!on ? "بسته" : m.reachable === false ? "ربات را بسته" : "فعال"}</td>
              <td className="p-2"><div className="flex gap-2">
                {on && <button type="button" className={BTN} disabled={!live || !!busy} onClick={() => act("test", m.id, `خبرنامه برای ${m.name} فرستاده شد.`)}>ارسال آزمایشی</button>}
                {on ? (confirm === m.id ? <button type="button" className={`${BTN} text-danger`} onClick={() => act("block", m.id, `دسترسی ${m.name} بسته شد.`)}>مطمئنم، ببند</button> : <button type="button" className={BTN} disabled={!!busy} onClick={() => setConfirm(m.id)}>بستن دسترسی</button>)
                  : <button type="button" className={BTN} disabled={!!busy} onClick={() => act("restore", m.id, `دسترسی ${m.name} باز شد.`)}>باز کردن دسترسی</button>}
              </div></td></tr>;
          })}</tbody></table></div>}
      </section>

      <section className="card p-5">
        <h2 className="mb-3 text-lg font-bold">سابقه</h2>
        {d.log.length ? <ul className="space-y-1 text-sm">{d.log.slice(0, 30).map((l, i) => <li key={i}><span className="text-xs text-text-muted">{time(l.at)}</span> — {l.text}</li>)}</ul> : <p className="text-sm text-text-muted">هنوز چیزی ثبت نشده است.</p>}
      </section>
    </div>
  );
}
