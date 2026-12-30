"use client";

import { useCallback, useEffect, useState } from "react";
import logo from "../../public/logo.png";

// مینی‌اپ تلگرام. عمداً بدون telegram-web-app.js: آن فایل از telegram.org می‌آید که در ایران بسته است؛
// همان اطلاعات را تلگرام در آدرس صفحه (tgWebAppData) می‌گذارد و دستورها با postEvent فرستاده می‌شود.

const faNum = (n, d = 1) => (typeof n === "number" ? n.toLocaleString("fa-IR", { maximumFractionDigits: d }) : "—");

function postEvent(name, data = {}) {
  try {
    if (window.TelegramWebviewProxy) window.TelegramWebviewProxy.postEvent(name, JSON.stringify(data));
    else if (window.external && "notify" in window.external) window.external.notify(JSON.stringify({ eventType: name, eventData: data }));
    else if (window.parent !== window) window.parent.postMessage(JSON.stringify({ eventType: name, eventData: data }), "https://web.telegram.org");
  } catch {}
}

function readLaunch() {
  const p = new URLSearchParams(window.location.hash.slice(1));
  let data = p.get("tgWebAppData"), theme = p.get("tgWebAppThemeParams");
  try {
    if (data) { sessionStorage.setItem("tgd", data); sessionStorage.setItem("tgt", theme || ""); }
    else { data = sessionStorage.getItem("tgd"); theme = sessionStorage.getItem("tgt"); }
  } catch {}
  let dark = false;
  try {
    const bg = JSON.parse(theme).bg_color.slice(1);
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(bg.slice(i, i + 2), 16));
    dark = 0.3 * r + 0.59 * g + 0.11 * b < 110;
  } catch {}
  return { data: data || "", dark, view: new URLSearchParams(window.location.search).get("v") || "home" };
}

const PATHS = {
  home: "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10", prices: "M4 19V5M4 19h16M8 15l4-5 3 3 5-7", news: "M5 4h14v16H5zM8 8h8M8 12h8M8 16h5",
  markets: "M12 3a9 9 0 100 18 9 9 0 000-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18", reports: "M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5",
  back: "M9 5l7 7-7 7", send: "M21 3L3 10l7 3 3 7z", search: "M11 4a7 7 0 100 14 7 7 0 000-14M16 16l5 5",
};
const Icon = ({ name }) => <svg viewBox="0 0 24 24" aria-hidden="true" className="ba-ic"><path d={PATHS[name]} /></svg>;
const TABS = [["home", "خانه"], ["prices", "قیمت‌ها"], ["news", "اخبار"], ["markets", "بازارها"], ["reports", "گزارش‌ها"]];

const Change = ({ value }) => value == null ? null : <span className={`ba-chg ${value > 0 ? "up" : value < 0 ? "down" : ""}`}>{value === 0 ? "بدون تغییر" : `${value > 0 ? "▲" : "▼"} ${faNum(Math.abs(value))}٪`}</span>;
const Card = ({ title, children, action }) => <section className="ba-card">{title && <header><h2>{title}</h2>{action}</header>}{children}</section>;
const Empty = ({ children }) => <p className="ba-empty">{children}</p>;

function NewsItem({ n, brief }) {
  const [open, setOpen] = useState(false);
  return (
    <article className={`ba-news ${n.impact}`}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="ba-meta"><b className={`ba-tag ${n.impact}`}>{n.impact_fa}</b>{n.date}{!brief && n.topic ? ` · ${n.topic}` : ""}</span>
        <strong>{n.title}</strong>
      </button>
      {open && <div className="ba-body"><p>{n.text}</p>{n.facts.length > 0 && <ul>{n.facts.map((f) => <li key={f}>{f}</li>)}</ul>}
        <p className="ba-src">{n.sources.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noreferrer" onClick={(e) => { if (window.TelegramWebviewProxy) { e.preventDefault(); postEvent("web_app_open_link", { url: s.url }); } }}>{s.name} ↗</a>)}</p></div>}
    </article>
  );
}

function ReportList({ list, onSend, sent }) {
  if (!list.length) return <Empty>گزارشی پیدا نشد.</Empty>;
  return list.map((r) => (
    <div key={r.key} className="ba-row">
      <span><strong>{r.title}</strong><small>{r.country} · نسخه‌ی {r.kind} · {r.date}</small></span>
      <button type="button" className="ba-send" disabled={!!sent[r.key]} onClick={() => onSend(r.key)}>{sent[r.key] === "ok" ? "فرستاده شد ✓" : sent[r.key] ? "در حال ارسال…" : <><Icon name="send" />دریافت</>}</button>
    </div>
  ));
}

export default function BotApp() {
  const [launch, setLaunch] = useState(null);
  const [route, setRoute] = useState({ view: "home", id: null });
  const [cache, setCache] = useState({});
  const [error, setError] = useState("");
  const [sent, setSent] = useState({});
  const [me, setMe] = useState(null);
  const [q, setQ] = useState("");
  const [toast, setToast] = useState("");

  const key = `${route.view}|${route.id || ""}`;
  const data = cache[key];

  const request = useCallback(async (url, init = {}) => {
    const r = await fetch(url, { ...init, headers: { "x-tg-init-data": launch.data, "content-type": "application/json" } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "ارتباط با سرور برقرار نشد.");
    return j;
  }, [launch]);

  useEffect(() => {
    const l = readLaunch();
    setLaunch(l);
    if (TABS.some(([t]) => t === l.view)) setRoute({ view: l.view, id: null });
    postEvent("web_app_ready");
    postEvent("web_app_expand");
    postEvent("web_app_set_header_color", { color: l.dark ? "#0f2233" : "#1d4a70" });
  }, []);

  const load = useCallback(() => {
    if (!launch) return;
    setError("");
    request(`/api/bot-app?view=${route.view}${route.id ? `&id=${encodeURIComponent(route.id)}` : ""}`)
      .then((j) => { setCache((c) => ({ ...c, [key]: j })); if (j.me) setMe(j.me); })
      .catch((e) => setError(e instanceof TypeError ? "ارتباط با سرور برقرار نشد." : e.message));
  }, [launch, request, route, key]);
  useEffect(() => { if (launch && !data) load(); }, [launch, data, load]);

  const go = (view, id = null) => { setRoute({ view, id }); setQ(""); setError(""); window.scrollTo(0, 0); };
  const say = (t) => { setToast(t); setTimeout(() => setToast(""), 3500); };

  async function sendReport(k) {
    setSent((s) => ({ ...s, [k]: "wait" }));
    try {
      await request("/api/bot-app", { method: "POST", body: JSON.stringify({ action: "send_report", key: k }) });
      setSent((s) => ({ ...s, [k]: "ok" }));
      say("فایل در گفت‌وگوی ربات فرستاده شد.");
    } catch (e) { setSent((s) => ({ ...s, [k]: null })); say(e.message); }
  }
  async function toggle(k) {
    const old = me;
    setMe({ ...me, [k]: !me[k] });
    try { const j = await request("/api/bot-app", { method: "POST", body: JSON.stringify({ action: "settings", key: k, value: !old[k] }) }); setMe((m) => ({ ...m, ...j })); }
    catch (e) { setMe(old); say(e.message); }
  }

  const tab = { country: "markets", competitor: "markets" }[route.view] || route.view;
  const search = (ph) => <label className="ba-search"><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={ph} aria-label={ph} /></label>;

  function body() {
    if (error) return <div className="ba-error"><p>{error}</p><button type="button" onClick={load}>تلاش دوباره</button></div>;
    if (!data) return <div className="ba-load" role="status" aria-label="در حال بارگذاری"><i /><i /><i /></div>;
    if (route.view === "home") return <>
      {data.headline && <section className="ba-hero"><small>توصیه‌ی هفته · {data.headline.date}</small><p>{data.headline.headline}</p></section>}
      <Card title="قیمت جوش شیرین" action={<button type="button" onClick={() => go("prices")}>همه</button>}>
        <div className="ba-grid">{data.prices.map((p) => <div key={p.country + p.type} className="ba-kpi"><small>{p.country} · {p.type}</small><b>{faNum(p.value, 0)}</b><em>دلار/تن</em><Change value={p.change} /></div>)}</div>
      </Card>
      <Card title="خبرهای مهم هفته" action={<button type="button" onClick={() => go("news")}>همه</button>}>{data.news.length ? data.news.map((n) => <NewsItem key={n.key} n={n} brief />) : <Empty>این هفته خبر تازه‌ای نبود.</Empty>}</Card>
      <Card title="اولویت‌های صادرات" action={<button type="button" onClick={() => go("markets")}>همه</button>}>{data.markets.map((m, i) => <Market key={m.country} m={m} i={i} go={go} />)}</Card>
      {me && <Card title="خبرنامه‌ی من">
        {[["weekly", "خبرنامه‌ی هفتگی", "شنبه‌ها ساعت ۹ صبح"], ["daily", "خبر مهم روزانه", "فقط روزهایی که خبر مهمی هست"]].map(([k, t, d]) => (
          <button key={k} type="button" role="switch" aria-checked={me[k]} className="ba-switch" onClick={() => toggle(k)}><span><strong>{t}</strong><small>{d}</small></span><i /></button>))}
      </Card>}
    </>;
    if (route.view === "prices") return <>{["sodium bicarbonate", "soda ash"].map((pr) => {
      const l = data.prices.filter((p) => p.product === pr);
      return l.length > 0 && <Card key={pr} title={l[0].product_fa}>{l.map((p, i) => <div key={i} className="ba-row"><span><strong>{p.country} <em className="ba-type">{p.type}</em></strong><small>{p.source}{p.source_date ? ` · ${p.source_date}` : ""}</small></span><span className="ba-price"><b>{p.text}</b><Change value={p.change} /></span></div>)}</Card>;
    })}<p className="ba-note">درصد تغییر نسبت به حدود یک ماه پیش است. قیمت FOB و CIF با هم مقایسه‌ی مستقیم نمی‌شوند.</p></>;
    if (route.view === "news") return <Card>{data.news.length ? data.news.map((n) => <NewsItem key={n.key} n={n} />) : <Empty>خبر تازه‌ای نیست.</Empty>}</Card>;
    if (route.view === "markets") return <>
      {search("جست‌وجوی کشور")}
      {!q && <Card title="رقبای اصلی"><div className="ba-chips">{data.competitors.map((c) => <button key={c.id} type="button" onClick={() => go("competitor", c.id)}>{c.name}</button>)}</div></Card>}
      <Card title="بازارهای هدف">{data.markets.map((m, i) => ({ m, i })).filter(({ m }) => m.country.includes(q.trim())).map(({ m, i }) => <Market key={m.country} m={m} i={i} go={go} />)}</Card>
    </>;
    if (route.view === "reports") {
      const t = q.trim();
      return <>{search("جست‌وجوی گزارش یا کشور")}<Card><ReportList list={data.reports.filter((r) => !t || `${r.title} ${r.country}`.includes(t))} onSend={sendReport} sent={sent} /></Card></>;
    }
    const isCountry = route.view === "country";
    return <>
      <button type="button" className="ba-back" onClick={() => go("markets")}><Icon name="back" />بازارها</button>
      <section className="ba-hero"><h1>{isCountry ? data.country : data.name}</h1><p>{isCountry ? (data.rank ? `رتبه‌ی ${faNum(data.rank)} در اولویت صادرات · امتیاز ${faNum(data.score)} از ۱۰۰` : "") : data.note}</p></section>
      {data.stats.length > 0 && <Card title="اعداد کلیدی"><div className="ba-grid">{data.stats.map((s) => <div key={s.label} className="ba-kpi"><small>{s.label}</small><b>{s.value}</b><em>{s.unit}</em></div>)}</div></Card>}
      {isCountry && data.suppliers.length > 0 && <Card title="تأمین‌کنندگان اصلی">{data.suppliers.map((s) => <div key={s.country} className="ba-bar"><span>{s.country}</span><i><u style={{ width: `${Math.min(100, s.share)}%` }} /></i><b>{faNum(s.share)}٪</b></div>)}<p className="ba-note">سهم از {data.suppliers_basis} واردات {data.suppliers_year}</p></Card>}
      {isCountry && data.tariff && <Card title="تعرفه"><p className="ba-text">{data.tariff}</p></Card>}
      {!isCountry && <Card title="خلاصه"><p className="ba-text">{data.summary}</p></Card>}
      {!isCountry && data.takeaways.length > 0 && <Card title="نکته‌های راهبردی"><ul className="ba-list">{data.takeaways.map((x) => <li key={x}>{x}</li>)}</ul></Card>}
      {data.reports.length > 0 && <Card title="گزارش‌ها"><ReportList list={data.reports} onSend={sendReport} sent={sent} /></Card>}
    </>;
  }

  return (
    <div className={`ba ${launch?.dark ? "dark" : ""}`}>
      <header className="ba-top"><img src={logo.src} width="38" height="38" alt="" /><span><strong>گزارش بازار</strong><small>سپهران شیمی</small></span></header>
      <main>{body()}</main>
      <nav className="ba-tabs" aria-label="بخش‌ها">{TABS.map(([t, label]) => <button key={t} type="button" aria-current={tab === t ? "page" : undefined} onClick={() => go(t)}><Icon name={t} />{label}</button>)}</nav>
      {toast && <div className="ba-toast" role="status">{toast}</div>}
    </div>
  );
}

function Market({ m, i, go }) {
  return <button type="button" className="ba-market" onClick={() => go("country", m.country)}><b>{faNum(i + 1)}</b><strong>{m.country}</strong><i><u style={{ width: `${Math.max(3, m.score)}%` }} /></i><em>{faNum(m.score, 0)}</em></button>;
}
