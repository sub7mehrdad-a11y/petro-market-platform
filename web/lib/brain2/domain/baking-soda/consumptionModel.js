// تخمین مصرف سرانه از GDP سرانه: ln(kg) = a + b·ln(gdp). همان محاسبه‌ی scripts/consumption_model.py (آزمون برابری: test-brain-alerts.mjs).
// اینجا روی جدولی که به آن داده می‌شود برازش می‌شود تا در آزمون بازپخش، کشور هدف هرگز در برازش نباشد (بدون نشت جواب).

// با key = MANUFACTURING همان مدل «برآورد دوم» را از ارزش افزوده‌ی صنعت ساخت سرانه می‌سازد؛ فیلد gdp در نقطه‌ها یعنی مقدار همان شاخص.

export const MIN_POINTS = 8;
const GDP = "gdp_per_capita_usd";
export const MANUFACTURING = "manufacturing_per_capita_usd";

/** نقطه‌های برازش از جدول کشورهای پژوهش‌شده. skip: کشورهایی که رقم IndexBox دارند و سرانه‌ی گزارش ندارند (مثل برزیل). */
export function modelPoints(table, skip = new Set(), key = GDP) {
  const out = [];
  for (const r of table) {
    const { population: pop, [key]: gdp } = r.indicators || {};
    const t = r.truth || {};
    if (!(pop > 0) || !(gdp > 0)) continue;
    if (t.per_capita_kg > 0) out.push({ country: r.country, gdp, kg: t.per_capita_kg });
    else if (t.imports_tons > 0 && t.domestic_production !== 1 && !skip.has(r.country)) out.push({ country: r.country, gdp, kg: (t.imports_tons * 1000) / pop });
  }
  return out;
}

export function fitModel(pts) {
  if (pts.length < MIN_POINTS) return null;
  const x = pts.map((p) => Math.log(p.gdp)), y = pts.map((p) => Math.log(p.kg));
  const mean = (v) => v.reduce((s, i) => s + i, 0) / v.length;
  const mx = mean(x), my = mean(y);
  const sxx = x.reduce((s, v) => s + (v - mx) ** 2, 0);
  if (!(sxx > 0)) return null;
  const b = x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0) / sxx;
  return { a: my - b * mx, b };
}

export const predictKg = (m, gdp) => Math.exp(m.a + m.b * Math.log(gdp));

/** خطای هر نقطه با کنارگذاشتن خودش؛ نسبت مدل به گزارش. */
export function looRatios(pts) {
  return pts.map((p) => {
    const m = fitModel(pts.filter((q) => q !== p));
    const kg = m ? predictKg(m, p.gdp) : null;
    return { ...p, loo_kg: kg, ratio: kg ? kg / p.kg : null };
  });
}

/** برآورد برای یک کشور از روی «کشورهای دیگر»: {kg, tons, lo, hi} یا null. */
export function estimateConsumption(row, others, skip, key = GDP) {
  const { population: pop, [key]: gdp } = row.indicators || {};
  if (!(pop > 0) || !(gdp > 0)) return null;
  const pts = modelPoints(others.filter((o) => o.country !== row.country), skip, key);
  const m = fitModel(pts);
  if (!m) return null;
  const errs = looRatios(pts).filter((r) => r.ratio).map((r) => Math.log(r.ratio) ** 2);
  if (!errs.length) return null;
  const f = Math.exp(1.28 * Math.sqrt(errs.reduce((s, v) => s + v, 0) / errs.length));
  const kg = predictKg(m, gdp);
  const tons = (kg * pop) / 1000;
  return { kg: Math.round(kg * 100) / 100, tons: Math.round(tons), lo: Math.round(tons / f), hi: Math.round(tons * f) };
}
