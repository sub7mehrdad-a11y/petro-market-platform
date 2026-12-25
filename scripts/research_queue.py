"""
اولویت تحقیق: گزارش بعدی برای کدام کشور؟ (کشورهایی که هنوز پرونده ندارند)

امتیاز = میانگین وزنی پنج مؤلفه (۰..۱) × ضریب‌ها × ۱۰۰؛ وزن‌ها و ضریب‌ها در data/brain/scoring_config.json ← research_queue.
- size: واردات Trade Map (اگر صادرات ایران به آن کشور بیشتر است، همان؛ Trade Map همسایه‌ها را کم ثبت می‌کند) و در کنارش مصرف برآوردی مدل GDP (فقط اگر برآورد داشته باشد)
- proximity: نیمی فاصله‌ی هوایی پایتخت تا نزدیک‌ترین بندر/مرز ایران، نیمی مزیت نسبت به فاصله‌ی متوسط تأمین‌کنندگان فعلی
- tariff: تعرفه‌ی متوسط + توافق تجاری با ایران؛ growth: رشد حجم واردات؛ price: ارزش واحد واردات (مشکوک = خنثی)
- ضریب‌ها: ریسک تحریم/بانکی، صادرکننده‌ی خالص، کشور بسته (حذف از فهرست)
rank_lo/rank_hi: بازه‌ی رتبه وقتی همه‌ی وزن‌ها و ضریب‌ها تصادفی تا ±۴۰٪ جابه‌جا شوند (۵٪ تا ۹۵٪ اجراها).
"""

import random


def _clamp(x):
    return max(0.0, min(1.0, x))


def _score(r, weights, factors):
    s = sum(weights[k] * r["components"][k] for k in weights) / sum(weights.values())
    for f in r["factors"]:
        s *= factors[f]
    return s * 100


def rank_corr(a, b):
    """همبستگی رتبه‌ای اسپیرمن دو دیکشنری با کلیدهای یکسان."""
    pos = lambda d: {c: i for i, c in enumerate(sorted(d, key=lambda c: (-d[c], c)))}
    x, y, n = pos(a), pos(b), len(a)
    return round(1 - 6 * sum((x[c] - y[c]) ** 2 for c in a) / (n * (n * n - 1)), 2) if n > 2 else None


def build(trade_map, researched, cfg, coords, estimates, iran_exports, union_of, helpers, companies_count, reports_of):
    """helpers: log_scale, lin, haversine, suspect(unit_value) از build_brain."""
    rc = cfg["research_queue"]
    ms, pr, gr, ub = cfg["market_size"], cfg["price_room"], cfg["growth"], cfg["union_bonus"]
    ports = [tuple(v) for v in cfg["iran_ports_latlon"].values()]
    restricted = set(rc["restricted_countries"])
    rows, excluded = [], []
    for name, t in trade_map.items():
        if name in researched or name in rc["skip"]:
            continue
        imp, exp = t.get("imports_2025") or {}, t.get("exports_2025") or {}
        tons_ok = lambda x: x.get("quantity") if str(x.get("quantity_unit") or "").lower() == "tons" else None
        q, xq, est = tons_ok(imp), tons_ok(exp), estimates.get(name)
        ir = iran_exports.get(name) or 0
        if not ((q or 0) >= rc["min_import_tons"] or (est and est["tons"] >= rc["min_est_tons"]) or ir >= rc["min_iran_export_tons"]):
            continue
        if name in rc["blocked"]:
            excluded.append({"country": name, "reason": rc["blocked"][name], "import_tons": q})
            continue
        size_i = helpers["log_scale"](max(q or 0, ir), ms["log_min_tons"], ms["log_max_tons"])
        size = size_i if not est else (1 - rc["est_blend"]) * size_i + rc["est_blend"] * helpers["log_scale"](est["tons"], ms["log_min_tons"], ms["log_max_tons"])
        ll = coords.get(t.get("iso2"))
        km = round(min(helpers["haversine"](ll, p) for p in ports)) if ll else None
        far = imp.get("avg_supplier_distance_km")
        near = _clamp(1 - km / rc["max_km"]) if km is not None else 0.3
        edge = _clamp(far / (far + km)) if far and km is not None else None  # ۰٫۵ = هم‌فاصله با تأمین‌کنندگان فعلی
        tar = imp.get("avg_tariff_pct")
        us, ulabel = ub["default"], None
        for u in union_of.get(name, []):
            v = ub.get(u.get("iran_status"), ub["default"])
            if v > us:
                us, ulabel = v, u.get("short_fa")
        g, uv = imp.get("growth_qty_5y_pct"), imp.get("unit_value_usd")
        suspect = bool(uv and helpers["suspect"](uv))
        comp = {
            "size": size,
            "proximity": near if edge is None else (near + edge) / 2,
            "tariff": 0.6 * (_clamp(1 - tar / rc["max_tariff_pct"]) if tar is not None else 0.5) + 0.4 * us,
            "growth": helpers["lin"](g, gr["min_pct"], gr["max_pct"]) if g is not None else gr["neutral_when_missing"],
            "price": helpers["lin"](uv, pr["unit_value_min"], pr["unit_value_max"]) if uv and not suspect else pr["neutral_when_missing"],
        }
        factors = []
        if name in restricted or any(u.get("iran_status") == "sanctioned_no_relation" for u in union_of.get(name, [])):
            factors.append("restricted")
        if xq and xq > (q or 0):
            factors.append("net_exporter")
        gaps = [lab for lab, v in (("حجم واردات", q), ("فاصله", km), ("تعرفه", tar), ("رشد", g), ("ارزش واحد", uv)) if v is None]
        rows.append({
            "country": name, "name_en": t.get("name_en"), "iso2": t.get("iso2"), "components": {k: round(v, 3) for k, v in comp.items()},
            "factors": factors, "import_tons": q, "export_tons": xq, "est_consumption": est, "distance_km": km, "avg_supplier_distance_km": far,
            "avg_tariff_pct": tar, "agreement": ulabel, "growth_5y_pct": g, "unit_value_usd": uv, "unit_value_suspect": suspect,
            "supplier_hhi": round(imp["supplier_concentration"] * 10000) if imp.get("supplier_concentration") is not None else None,
            "iran_export_tons": ir or None, "companies_in_bank": companies_count.get(name, 0), "reports": reports_of.get(name, 0), "data_gaps": gaps,
        })
    for r in rows:
        r["score"] = round(_score(r, rc["weights"], rc["factors"]), 1)
    rows.sort(key=lambda r: (-r["score"], r["country"]))
    # پایداری رتبه: وزن‌ها قضاوت‌اند، نه اندازه‌گیری؛ پس نشان می‌دهیم با وزن دیگر رتبه چقدر جابه‌جا می‌شود
    rnd, ranks = random.Random(7), {r["country"]: [] for r in rows}
    for _ in range(400):
        w = {k: v * rnd.uniform(0.6, 1.4) for k, v in rc["weights"].items()}
        f = {k: min(1.0, v * rnd.uniform(0.6, 1.4)) for k, v in rc["factors"].items()}
        for i, r in enumerate(sorted(rows, key=lambda r: -_score(r, w, f)), 1):
            ranks[r["country"]].append(i)
    for i, r in enumerate(rows, 1):
        v = sorted(ranks[r["country"]])
        r["rank"], r["rank_lo"], r["rank_hi"] = i, v[int(len(v) * 0.05)], v[int(len(v) * 0.95) - 1]
    return rows, sorted(excluded, key=lambda e: -(e["import_tons"] or 0))
