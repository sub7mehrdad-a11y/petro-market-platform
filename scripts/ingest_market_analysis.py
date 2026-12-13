"""
ورود بخش‌های «غیرمحرمانه»ی گزارش «تحلیل جامع بازار صادرات جوش شیرین» (تحقیق و توسعه، آذر ۱۴۰۵) به data/market_analysis.json.

⚠ مخزن گیت عمومی است و خود گزارش محرمانه است (فروش، قیمت فروش، هزینه‌ی تمام‌شده، سود، مشتری). فقط سطح بازار می‌آید:
  واردات کشور، جریان ایران (گمرک)، پتانسیل واردات از ایران، تمرکز تأمین‌کنندگان (هرفیندال)، بازار هر گرید، نیاز دارویی،
  قیمت قفسه‌ی خرده‌فروشی، قیمت بازار مقصد و هزینه‌ی انتقال، دسترسی مسیر، وضعیت بازار (مسدود/باز)، گروه/راهبرد (برچسب).
  عمداً نمی‌آید: فروش شرکت، میانگین قیمت فروش، سهم شرکت، پتانسیل شرکت، سود هر تن و سالانه، امتیاز اولویت، هزینه‌ی تمام‌شده،
  FOB واقعی شرکت، مشتریان و یافته‌های خیمیا. (نسخه‌ی کامل فقط در «آرشیو گزارش‌های محرمانه» روی سرور است.)

اجرا:
    python scripts/ingest_market_analysis.py --map "<نقشه‌ی تعاملی.html>" --docx "<گزارش.docx>"
"""

import argparse
import json
import os
import re
import sys

import docx

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE_DIR, "data", "market_analysis.json")
FA2EN = str.maketrans("۰۱۲۳۴۵۶۷۸۹٬٫−", "0123456789,.-")

# ضریب دسترسی مسیر (قاعده‌ی خود گزارش، بخش ۱): ۱ مرز زمینی؛ ۰٫۷ راه‌آهن/عبور از چند کشور/خلیج فارس با ریسک جنگی؛
# ۰٫۵ مسیر دریایی بلند با ریسک تنگه‌ی هرمز؛ ۰ مسدود. خود گزارش ضریب هر کشور را چاپ نکرده؛ این‌جا از «مسیر ورود» هر کشور
# (متن نقشه‌ی گزارش) به همان قاعده نگاشت شده است ⇒ inferred=True. مسیر نامعلوم ⇒ ضریب None (امتیاز خنثی).
ACCESS = {
    "عراق": ("land", 1.0, "مرز زمینی مهران تا بغداد"),
    "عربستان سعودی": ("sea_gulf", 0.7, "بوشهر تا دمام در خلیج فارس (ریسک جنگی)"),
    "کویت": ("multi_country", 0.7, "خرمشهر تا شویخ از خاک عراق"),
    "ازبکستان": ("rail_multi", 0.7, "سرخس تا بخارا، ریل و جاده از چند کشور"),
    "تاجیکستان": ("rail_multi", 0.7, "سرخس تا دوشنبه از راه بخارا"),
    "قرقیزستان": ("rail_multi", 0.7, "مشهد تا بیشکک ریلی"),
    "قزاقستان": ("rail_multi", 0.7, "مسیر دریای خزر تا آکتائو"),
    "ارمنستان": ("land", 1.0, "شیراز تا ایروان جاده‌ای از مرز مستقیم"),
    "هند": ("sea_long", 0.5, "بندرعباس تا نهاوا شِوا دریایی بلند"),
    "برزیل": ("sea_long", 0.5, "ترانزیت دریایی بلند از جبل‌علی یا صلاله"),
    "اردن": ("sea_long", 0.5, "عقبه ۲٬۰۷۶ کیلومتر دریایی"),
    "کنیا": ("sea_long", 0.5, "بوشهر یا بندرعباس تا ممباسا دریایی بلند"),
    "امارات": ("blocked", 0.0, "ممنوعیت تجارت با ایران از مرداد ۱۴۰۵"),
    "سوریه": ("blocked", 0.0, "مانع سیاسی و نبود هزینه‌ی انتقال معتبر"),
}
# جاهایی که «واردات کشور» در گزارش جامع با واردات ثبت‌شده‌ی پروفایل پلتفرم فرق دارد (مبنای متفاوت؛ تناقض نیست ولی باید دیده شود)
IMPORT_NOTES = {
    "کویت": "۱٬۶۰۰ تن برآورد مصرف مدلی است (پروفایل کویت: واردات ثبت‌شده‌ی ۲۰۲۵ ۱٬۲۱۳ تن)؛ بخشی از کالا در امارات و عربستان ترخیص می‌شود.",
    "کنیا": "۹٬۸۰۵ تن میانگین ۲۰۲۲ تا ۲۰۲۴ (پروفایل کنیا: ۱۰٬۹۸۷ تن در ۲۰۲۴)؛ مبنای دوره فرق دارد.",
}
BLOCKED_REASON = {"امارات": "ممنوعیت تجارت با ایران از مرداد ۱۴۰۵", "سوریه": "مانع سیاسی (گزارش جامع: مسدود)"}

FINDINGS = [
    "امارات: به‌دلیل ممنوعیت تجارت با ایران از مرداد ۱۴۰۵ بازار بسته است و پتانسیل واردات از ایران صفر گرفته شد؛ تناژ باید به مقصدهای جایگزین (عمان، قطر، کویت، عربستان) منتقل شود.",
    "برزیل و هند (و کنیا) از بزرگ‌ترین بازارهای واردات‌اند ولی چین/هند ارزان‌ترند و مسیر برای ایران دریایی و پرریسک است؛ بازار بزرگ به‌تنهایی پتانسیل در دسترس ایران نیست.",
    "پتانسیل واردات از ایران (جریان فعلی + سهم قابل‌جذب از رقبا) در روسیه و عراق با فاصله‌ی زیاد از دیگران در صدر است؛ سپس ازبکستان، افغانستان، عربستان و آذربایجان.",
    "قاعده‌ی سهم قابل‌جذب از هر رقیب: اگر قیمتش بیش از ۲۰ دلار بالاتر از قیمت رسیده‌ی کالای ایران (CIF) باشد ۳۵٪ حجمش؛ در بازه‌ی ±۲۰ دلار ۱۰٪؛ اگر ارزان‌تر باشد صفر؛ سپس در ضریب دسترسی مسیر (۱ مرز زمینی، ۰٫۷ ریل/چندکشوری/خلیج فارس پرریسک، ۰٫۵ دریایی بلند، ۰ مسدود) ضرب می‌شود.",
    "تمرکز تأمین‌کنندگان (هرفیندال): روسیه (۷٬۸۷۵)، قزاقستان (۶٬۵۵۱)، عراق (۵٬۴۶۶) و تانزانیا (۶٬۳۶۳) متمرکزند؛ بازار ازبکستان (۱٬۶۱۷)، اردن، کویت و قرقیزستان پراکنده‌اند. ارقام کران پایین‌اند، چون تأمین‌کنندگان کوچک پراکنده فرض شده‌اند.",
    "در قزاقستان و قرقیزستان قیمت واقعی رقبای فله (حدود ۳۰۵ تا ۳۵۱ دلار) و هزینه‌ی انتقال زیاد، گرید فله را جذاب نمی‌کند؛ میانگین بالای واردات این دو کشور از بسته‌بندی خرده‌فروشی برندهای روسی ناشی است.",
    "گرید دامی از نظر استاندارد کمتر از خوراکی نیست (هم‌قیمت)؛ گرید صنعتی حدود ۸۰٪ قیمت خوراکی معامله می‌شود و در مقصدهای دور قیمتش جوابگوی انتقال نیست.",
    "گرید دارویی/دیالیز: نیاز سالانه = بیماران همودیالیز × ۸۸٫۶ کیلوگرم؛ قیمت‌های گمرکی کالای دارویی‌نما از ۱٬۰۰۰ دلار بر تن آغاز می‌شود (چند برابر خوراکی)؛ نیاز از واردات همین کد جدا و با سهم گریدهای دیگر جمع نمی‌شود؛ ورود نیازمند فارماکوپه (EP/USP)، GMP و ثبت محصول در هر کشور است.",
    "بسته‌بندی خرده‌فروشی: بیشترین ارزش قفسه در عربستان است؛ در روسیه و قزاقستان قیمت قفسه پایین و رقابت برندهای محلی شدید است؛ ارزش قفسه درآمد شرکت نیست.",
]


def num(s):
    s = str(s or "").translate(FA2EN).replace(",", "").replace("*", "").strip()
    m = re.search(r"-?\d+(?:\.\d+)?", s)
    return float(m.group()) if m else None


def clean_country(s):
    return re.sub(r"\s*\*\s*$", "", str(s).strip())


def read_tables(path):
    d = docx.Document(path)
    out = []
    for t in d.tables:
        rows = []
        for r in t.rows:
            seen, cells = set(), []
            for c in r.cells:
                if id(c._tc) in seen:
                    continue
                seen.add(id(c._tc))
                cells.append(c.text.strip().replace("\n", " / "))
            rows.append(cells)
        out.append(rows)
    return out


def find_table(tables, *needles):
    for t in tables:
        head = " ".join(t[0])
        if all(n in head for n in needles):
            return t
    raise SystemExit(f"جدول با سرستون {needles} پیدا نشد")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--map", required=True)
    ap.add_argument("--docx", required=True)
    args = ap.parse_args()

    # --- نقشه‌ی تعاملی: داده‌ی ساخت‌یافته‌ی هر کشور
    m = open(args.map, encoding="utf-8").read()
    scripts = re.findall(r"<script[^>]*>(.*?)</script>", m, flags=re.S)
    s = next(x for x in scripts if "const DATA=" in x)
    D, _ = json.JSONDecoder().raw_decode(s, s.index("const DATA=") + len("const DATA="))
    mp = {c["fa"]: c for c in D["countries"]}

    tabs = read_tables(args.docx)
    t_rank = find_table(tabs, "هرفیندال", "پتانسیل واردات از ایران")
    t_pharma = find_table(tabs, "بیماران همودیالیز")
    t_retail = find_table(tabs, "قیمت قفسه")
    t_price = find_table(tabs, "قیمت بازار مقصد")
    t_prio = find_table(tabs, "گروه", "اطمینان")

    hhi = {clean_country(r[1]): num(r[7]) for r in t_rank[1:]}
    pharma = {clean_country(r[1]): {"patients": num(r[2]), "need_t": num(r[3]), "customs_note": r[5]} for r in t_pharma[1:]}
    retail = {}
    for r in t_retail[1:]:
        rng = [float(x) for x in re.findall(r"\d+(?:\.\d+)?", r[3].translate(FA2EN))]
        retail[clean_country(r[1])] = {"market_t": num(r[2]), "shelf_usd_per_kg": rng[:2] or None, "shelf_value_musd": num(r[4]), "access": r[5]}
    price = {}
    for r in t_price[1:]:
        real_sale = "قیمت واقعی فروش" in r[3]  # قیمت فروش شرکت است ⇒ نمی‌آید
        price[clean_country(r[0])] = {
            "market_price_usd_t": None if r[1] in ("—", "") else num(r[1]),
            "transport_usd_t": None if r[2] in ("—", "") else num(r[2]),
            "achievable_fob_usd_t": None if (real_sale or r[3] in ("—", "")) else num(r[3]),
        }
    prio = {clean_country(r[2]): {"group": r[0], "confidence": r[11]} for r in t_prio[1:]}

    countries = {}
    for fa_name, c in mp.items():
        mm = c.get("m") or {}
        rows = {r[0]: r[1] for r in c["rows"]}
        direct = num(rows.get("فاصله‌ی مستقیم از مبدأ"))
        cls, factor, basis = ACCESS.get(fa_name, (None, None, None))
        rec = {
            "total_imports_t": mm.get("T"),
            "iran_flow_t": mm.get("iran"),
            "iran_potential_t": None if mm.get("I") is None else round(mm["I"]),
            "supplier_hhi": hhi.get(fa_name),
            "grade_market_t": {k: (None if mm.get(k) is None else round(mm[k])) for k in ("food", "feed", "industrial", "retail")},
            "pharma_need_t": None if mm.get("pharma") is None else round(mm["pharma"]),
            "dialysis_patients": (pharma.get(fa_name) or {}).get("patients"),
            "retail_shelf_usd_per_kg": (retail.get(fa_name) or {}).get("shelf_usd_per_kg"),
            "market_price_usd_t": (price.get(fa_name) or {}).get("market_price_usd_t"),
            "transport_usd_t": (price.get(fa_name) or {}).get("transport_usd_t"),
            "achievable_fob_usd_t": (price.get(fa_name) or {}).get("achievable_fob_usd_t"),
            "route": rows.get("مسیر ورود"),
            "direct_km_from_iran": direct,
            "access": None if cls is None else {"class": cls, "factor": factor, "basis": basis, "inferred": True},
            "imports_note": IMPORT_NOTES.get(fa_name),
            "status": "blocked" if cls == "blocked" else "open",
            "blocked_reason": BLOCKED_REASON.get(fa_name),
            "strategy": c.get("strategy"),
            "group": (prio.get(fa_name) or {}).get("group"),
            "confidence": (prio.get(fa_name) or {}).get("confidence"),
        }
        countries[fa_name] = {k: v for k, v in rec.items() if v is not None}

    out = {
        "_comment": "بخش‌های غیرمحرمانه‌ی «تحلیل جامع بازار صادرات جوش شیرین» (تحقیق و توسعه، آذر ۱۴۰۵). ساخته‌شده با scripts/ingest_market_analysis.py. فروش/قیمت فروش/هزینه/سود/مشتری عمداً نیست (مخزن عمومی است).",
        "version": "2026-12",
        "source": "تحلیل جامع بازار صادرات جوش شیرین (گزارش محرمانه‌ی مدیریتی، تحقیق و توسعه‌ی بازار سپهران شیمی، آذر ۱۴۰۵)",
        "periods": "واردات کشورها ۲۰۲۵؛ جریان ایران: گمرک ایران ده‌ماهه‌ی ۱۴۰۴ سالانه‌شده (×۱۲/۱۰)",
        "method": {
            "iran_capture": {"gap_usd_over": 20, "share_if_rival_dearer": 0.35, "share_if_within": 0.10, "share_if_cheaper": 0.0},
            "access_factor": {"land": 1.0, "rail_multi_or_gulf_risk": 0.7, "sea_long_hormuz_risk": 0.5, "blocked": 0.0},
            "grade_share_avg_pct": {"food": 32.4, "retail": 23.4, "feed": 16.4, "industrial": 18.4},
            "industrial_price_factor": 0.80,
            "dialysis_kg_per_patient_year": 88.6,
            "hhi_note": "کران پایین؛ تأمین‌کنندگان کوچک پراکنده فرض شده‌اند",
        },
        "findings": FINDINGS,
        "countries": countries,
    }
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"نوشته شد: {OUT} — {len(countries)} کشور")
    for name, v in countries.items():
        print(f"  {name}: واردات {v.get('total_imports_t')} | پتانسیل ایران {v.get('iran_potential_t')} | HHI {v.get('supplier_hhi')} | دسترسی {v.get('access', {}).get('factor')} | {v.get('status')}")


if __name__ == "__main__":
    main()
