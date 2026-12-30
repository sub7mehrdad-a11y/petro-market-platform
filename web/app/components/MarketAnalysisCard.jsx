// کارت «تحلیل جامع بازار صادرات» در صفحه‌ی هر کشور (data/market_analysis.json؛ فقط سطح بازار، بدون فروش/هزینه‌ی شرکت).
const nf = new Intl.NumberFormat("fa-IR");
const fa = (n) => (n == null ? "—" : nf.format(Math.round(n)));
const GRADE_FA = { food: "خوراکی", feed: "دامی", industrial: "صنعتی", retail: "خرده‌فروشی" };
const ACCESS_FA = { land: "مرز زمینی", sea_gulf: "دریای خلیج فارس (ریسک جنگی)", multi_country: "عبور از کشور دیگر", rail_multi: "ریل/چند کشور", sea_long: "دریایی بلند (ریسک هرمز)", blocked: "مسدود" };

function hhiLabel(h) {
  if (h == null) return null;
  return h < 1500 ? "پراکنده" : h <= 2500 ? "تمرکز متوسط" : "متمرکز";
}

function Row({ label, children }) {
  if (children == null || children === false) return null;
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border py-2 text-sm last:border-0">
      <dt className="text-text-muted">{label}</dt>
      <dd className="text-end font-medium text-text">{children}</dd>
    </div>
  );
}

export default function MarketAnalysisCard({ data }) {
  if (!data) return null;
  const blocked = data.status === "blocked";
  const gm = data.grade_market_t || {};
  const grades = Object.entries(GRADE_FA).filter(([k]) => gm[k] != null).map(([k, l]) => `${l} ${fa(gm[k])}`).join(" · ");
  const acc = data.access;
  return (
    <section className="card p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">تحلیل جامع بازار صادرات</h2>
        {data.group && !blocked && <span className="rounded-full bg-primary-soft px-3 py-1 text-xs text-primary-hover">{data.group}{data.strategy ? ` · ${data.strategy}` : ""}</span>}
      </div>
      {blocked && (
        <p className="mb-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          بازار مسدود: {data.blocked_reason || "ممنوعیت تجاری"}. پتانسیل واردات از ایران صفر در نظر گرفته شده است.
        </p>
      )}
      <dl>
        <Row label={`واردات سالانه‌ی کشور (${data.imports_period || "تحلیل جامع"})`}>{data.total_imports_t != null ? `${fa(data.total_imports_t)} تن` : null}</Row>
        <Row label="جریان فعلی ایران (گمرک، سالانه‌شده)">{data.iran_flow_t != null ? `${fa(data.iran_flow_t)} تن` : null}</Row>
        <Row label="پتانسیل واردات از ایران">{data.iran_potential_t != null ? `${fa(data.iran_potential_t)} تن` : null}</Row>
        <Row label="ضریب دسترسی مسیر">{acc ? `${nf.format(acc.factor)} — ${ACCESS_FA[acc.class] || acc.class}${acc.inferred ? " (برآورد از نوع مسیر)" : ""}` : null}</Row>
        <Row label="مسیر ورود">{data.route}</Row>
        <Row label="تمرکز تأمین‌کنندگان (هرفیندال)">{data.supplier_hhi != null ? `${fa(data.supplier_hhi)} — ${hhiLabel(data.supplier_hhi)}` : null}</Row>
        <Row label="بازار هر گرید (تن در سال)">{grades || null}</Row>
        <Row label="نیاز گرید دارویی/دیالیز">{data.pharma_need_t != null ? `${fa(data.pharma_need_t)} تن${data.dialysis_patients ? ` (${fa(data.dialysis_patients)} بیمار همودیالیز)` : ""}` : null}</Row>
        <Row label="قیمت قفسه‌ی بسته‌ی خرده‌فروشی">{data.retail_shelf_usd_per_kg ? `${data.retail_shelf_usd_per_kg.map((x) => nf.format(x)).join(" تا ")} دلار بر کیلوگرم` : null}</Row>
        <Row label="قیمت بازار مقصد / هزینه‌ی انتقال">{data.market_price_usd_t != null ? `${fa(data.market_price_usd_t)} / ${fa(data.transport_usd_t)} دلار بر تن` : null}</Row>
      </dl>
      {data.imports_note && <p className="mt-3 text-xs text-warning">توجه: {data.imports_note}</p>}
      <p className="mt-3 text-xs text-text-muted">
        منبع: {data.source}. دوره‌ها: {data.periods}. اعداد فروش و هزینه‌ی شرکت در این کارت نیست (گزارش کامل در «گزارش‌های محرمانه»ی آرشیو، فقط بازرگانی).
      </p>
    </section>
  );
}
