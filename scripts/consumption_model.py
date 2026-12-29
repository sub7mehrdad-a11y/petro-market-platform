"""
تخمین مصرف جوش شیرین از روی GDP سرانه (برای کشورهایی که گزارش ندارند).

مدل: ln(مصرف سرانه) = a + b·ln(GDP سرانه)، برازش‌شده روی کشورهای پژوهش‌شده‌ی خودمان.
- مصرف سرانه: رقم گزارش؛ اگر نبود واردات÷جمعیت برای کشوری که تولید داخلی ثبت‌شده و رقم IndexBox ندارد.
- کشورهای IndexBox (غرب، چین) عمداً کنار گذاشته شده‌اند: مصرف صنعتی/FGD دارند و خطای میانه را از ۲۶٪ به ۵۴٪ می‌برند.
- خطا با کنارگذاشتن خود کشور (leave-one-out) سنجیده می‌شود؛ بازه‌ی ۸۰٪ از همان خطا می‌آید.

برآورد دوم (industry): همان مدل با «ارزش افزوده‌ی صنعت ساخت سرانه» (بانک جهانی) به‌جای GDP. فقط کنار برآورد اصلی می‌آید و جایش را نمی‌گیرد:
روی کشورهای خودمان خطای کمتری دارد، ولی روی واردات سرانه‌ی ۱۱۳ کشور بهتر نبود. اختلاف دو برآورد هم نشانه‌ی خطا نیست (همبستگی ≈ ۰)، پس هشدار نمی‌سازد.

همین محاسبه در web/lib/brain2/domain/baking-soda/consumptionModel.js هست (test-brain-alerts.mjs برابری را می‌سنجد).
"""

import math

# کشورهای پردرآمدِ نقاط برازش همه خلیج فارس‌اند؛ مدل برای پردرآمدهای دیگر (اروپا، ژاپن…) سنجیده نشده و برآورد نمی‌دهد.
GULF = {"عمان", "قطر", "بحرین"}


def _num(x):
    return x if isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) else None


def per_capita_kg(prof, pop):
    """مصرف سرانه‌ی ثبت‌شده‌ی گزارش یا None."""
    ss, rt = prof.get("supply_stats") or {}, prof.get("real_trade_stats") or {}
    if _num(ss.get("per_capita_kg")):
        return ss["per_capita_kg"]
    cons = _num(ss.get("apparent_consumption_tons"))
    lo, hi = _num(rt.get("apparent_consumption_min_tons")), _num(rt.get("apparent_consumption_max_tons"))
    if cons is None and lo is not None and hi is not None:
        cons = (lo + hi) / 2
    return math.floor(cons * 100000 / pop + 0.5) / 100 if cons and pop else None


def imports_tons(prof):
    rt, rb = prof.get("real_trade_stats") or {}, prof.get("report_import_breakdown") or {}
    for v in (rt.get("imports_tons"), rb.get("total_tons"), (prof.get("total_import_volume") or {}).get("value")):
        if _num(v) is not None:
            return v
    return None


def points(profiles, population, indexbox, key="gdp_per_capita_usd"):
    """نقطه‌های برازش؛ gdp = مقدار شاخص key (برای برآورد دوم: صنعت ساخت سرانه)."""
    out = []
    for c, prof in profiles.items():
        p = population.get(c) or {}
        pop, gdp = _num(p.get("population")), _num(p.get(key))
        if not pop or not gdp:
            continue
        gdp = math.floor(gdp + 0.5)
        y, basis = per_capita_kg(prof, pop), "report"
        if not y:
            imp = imports_tons(prof)
            if not imp or c in indexbox or (_num((prof.get("supply_stats") or {}).get("production_tons")) or 0) > 0:
                continue
            y, basis = imp * 1000 / pop, "imports"
        out.append({"country": c, "gdp": gdp, "kg": y, "basis": basis})
    return out


def fit(pts):
    x, y = [math.log(p["gdp"]) for p in pts], [math.log(p["kg"]) for p in pts]
    mx, my = sum(x) / len(x), sum(y) / len(y)
    b = sum((i - mx) * (j - my) for i, j in zip(x, y)) / sum((i - mx) ** 2 for i in x)
    return my - b * mx, b


def predict(coef, gdp):
    return math.exp(coef[0] + coef[1] * math.log(gdp))


def _median(v):
    v = sorted(v)
    m = len(v) // 2
    return v[m] if len(v) % 2 else (v[m - 1] + v[m]) / 2


def build(profiles, population, indexbox, stamp=None):
    """خروجی JSON مدل، یا None اگر نقطه‌ی کافی نباشد. برآورد دوم زیر industry و estimates[کشور].industry."""
    out = _build(profiles, population, indexbox, "gdp_per_capita_usd")
    if not out:
        return None
    ind = _build(profiles, population, indexbox, "manufacturing_per_capita_usd")
    if ind:
        for c, e in ind.pop("estimates").items():
            if c in out["estimates"]:
                out["estimates"][c]["industry"] = e
        # خطای برآورد اصلی روی همان کشورها، تا مقایسه‌ی دو خطا منصفانه باشد
        same = {p["country"] for p in ind["points"]}
        ind["error"]["gdp_same_countries_pct"] = round(100 * _median([abs(p["loo_kg"] / p["kg"] - 1) for p in out["points"] if p["country"] in same]))
    return {"_note": "ساخته‌ی scripts/consumption_model.py؛ دستی ویرایش نشود. برآورد است، نه آمار.", "generated_at": stamp, **out, "industry": ind}


def _build(profiles, population, indexbox, key):
    pts = points(profiles, population, indexbox, key)
    if len(pts) < 8:
        return None
    loo, base = [], []
    for p in pts:
        rest = [q for q in pts if q is not p]
        p["loo_kg"] = round(predict(fit(rest), p["gdp"]), 3)
        loo.append(p["loo_kg"] / p["kg"])
        base.append(_median([q["kg"] for q in rest]) / p["kg"])
    sd = math.sqrt(sum(math.log(r) ** 2 for r in loo) / len(loo))
    f80 = math.exp(1.28 * sd)
    coef = fit(pts)
    est, known = {}, {p["country"] for p in pts}
    for c, p in population.items():
        pop, gdp = _num(p.get("population")), _num(p.get(key))
        if not pop or not gdp or c in indexbox or (p.get("income_level") == "High income" and c not in GULF and c not in known):
            continue
        kg = predict(coef, gdp)
        tons = kg * pop / 1000
        est[c] = {"kg": round(kg, 2), "tons": round(tons), "lo": round(tons / f80), "hi": round(tons * f80)}
    return {
        "a": coef[0], "b": coef[1], "sd_log": sd, "factor80": f80,
        "error": {"n": len(pts), "model_median_pct": round(100 * _median([abs(r - 1) for r in loo])), "baseline_median_pct": round(100 * _median([abs(r - 1) for r in base])),
                  "within_2x": sum(1 for r in loo if 0.5 < r < 2)},
        "points": pts, "estimates": est,
    }
