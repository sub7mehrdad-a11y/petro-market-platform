"use client";

import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import { CHART, CHART_IRAN, CHART_OTHER, CHART_GRID, CHART_TEXT } from "@/lib/chartTheme";
import { fa } from "../salesUi";

const axis = { fontSize: 11, tick: { fill: CHART_TEXT } };
const TOP_N = 6;

// برچسب کوتاه ستون برای محور افقی نمودار
const shortLabel = (key, curYear) => {
  const [y, src] = key.split("|");
  if (src === "current") return `${y} امسال`;
  return +y === curYear ? `${y} قدیم` : y;
};

const tip = (v, name) => [`${fa(v, 0)} تن`, name];

function Frame({ title, note, height = 300, children }) {
  return (
    <section className="card p-5">
      <h2 className="mb-1 text-sm font-bold">{title}</h2>
      {note && <p className="mb-3 text-xs leading-6 text-text-muted">{note}</p>}
      <div dir="ltr">
        <ResponsiveContainer width="100%" height={height}>{children}</ResponsiveContainer>
      </div>
    </section>
  );
}

/** روند تناژ سالانه: کل سال در برابر «تا همین روز سال» */
export function YearTrendChart({ c }) {
  const data = c.years.map((y) => ({
    label: shortLabel(`${y.year}|${y.source}`, c.cur_year),
    tons: Math.round(y.tons),
    ytd: Math.round(y.ytd_tons),
    current: y.source === "current",
  }));
  return (
    <Frame
      title="روند تناژ سفارش‌های قطعی به تفکیک سال"
      note="ستون پررنگ کل سال است و ستون کم‌رنگ فقط تا همین روز سال (برای مقایسه‌ی منصفانه با امسال). ۲۰۱۹ فقط از مهر به بعد در فایل است. «۲۰۲۶ قدیم» از فهرست قدیم و «۲۰۲۶ امسال» از گزارش فروش امسال است؛ این دو را با هم جمع نکنید."
    >
      <BarChart data={data} margin={{ top: 8, right: 12, left: 8, bottom: 4 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} vertical={false} />
        <XAxis dataKey="label" {...axis} interval={0} />
        <YAxis {...axis} tickFormatter={(v) => fa(v, 0)} width={56} />
        <Tooltip formatter={tip} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="tons" name="کل سال" fill={CHART_IRAN} radius={[3, 3, 0, 0]} />
        <Bar dataKey="ytd" name="تا همین روز سال" fill={CHART[0]} fillOpacity={0.55} radius={[3, 3, 0, 0]} />
      </BarChart>
    </Frame>
  );
}

/** سهم کشورها در تناژ هر سال (پشته‌ای؛ ۶ کشور اصلی + سایر) */
export function CountryTrendChart({ c }) {
  const top = (c.countries || []).slice(0, TOP_N);
  if (!top.length) return null;
  const totals = Object.fromEntries(c.years.map((y) => [`${y.year}|${y.source}`, y.tons]));
  const data = c.columns.map((col) => {
    const row = { label: shortLabel(col, c.cur_year) };
    let sum = 0;
    for (const t of top) {
      const v = Math.round(t.by[col] || 0);
      row[t.name] = v;
      sum += v;
    }
    row["سایر"] = Math.max(0, Math.round((totals[col] || 0) - sum));
    return row;
  });
  return (
    <Frame
      title={`تناژ ${fa(top.length)} کشور اصلی در هر سال`}
      note="هر ستون کل تناژ آن سال است، به تفکیک کشور مقصد. «سایر» بقیه‌ی کشورهاست. برای مقصدهای ترکیبی کل تناژ به اولین کشور داده شده است."
      height={340}
    >
      <BarChart data={data} margin={{ top: 8, right: 12, left: 8, bottom: 4 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} vertical={false} />
        <XAxis dataKey="label" {...axis} interval={0} />
        <YAxis {...axis} tickFormatter={(v) => fa(v, 0)} width={56} />
        <Tooltip formatter={tip} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {top.map((t, i) => <Bar key={t.name} dataKey={t.name} stackId="c" fill={CHART[i % CHART.length]} />)}
        <Bar dataKey="سایر" stackId="c" fill={CHART_OTHER} radius={[3, 3, 0, 0]} />
      </BarChart>
    </Frame>
  );
}
