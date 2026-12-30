"""گزارش بازار جوش شیرین افغانستان ۱۴۰۴: docx کاربر → HTML خودبسنده (همان سیستم طراحی گزارش‌های امارات/کویت/تانزانیا).

⚠ مخزن گیت عمومی است و docx شامل داده‌ی محرمانه‌ی شرکت است (فروش به تفکیک مرز/ناحیه، تمرکز خریداران، قیمت فروش و بهای تمام‌شده‌ی
پاکت ۵۰۰ گرمی و سود ناخالص). پس دو خروجی:
  --public  (پیش‌فرض)  نسخه‌ی سطح بازار برای مخزن/سایت: بخش‌های «تحلیل فروش شرکت» و «پاکت مصرفی ۵۰۰ گرمی»، ردیف فروش جدول
            خلاصه، جمله‌های فروش/قیمت فروش شرکت و نقشه‌ی تصویریِ حاوی نقاط فروش حذف می‌شود؛ بقیه‌ی متن عیناً از docx.
  --full    نسخه‌ی کامل، فقط برای «آرشیو گزارش‌های محرمانه» روی سرور (هرگز داخل reports/ یا web/public/ نرود).
متن عیناً از docx می‌آید (به‌جز FIXES)؛ جدول‌ها از خود docx؛ نمودارها (میله‌ای ساده، بدون کتابخانه) از روی جدول‌های همان گزارش.
قالب (CSS) از گزارش امارات گرفته می‌شود.

اجرا:  python scripts/build_afghanistan_report_html.py <docx> <out.html> [--full]
"""
from __future__ import annotations

import base64
import html
import re
import sys
import zipfile
from pathlib import Path

import docx
from docx.table import Table
from docx.text.paragraph import Paragraph

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import docx_blocks  # noqa: E402

TEMPLATE = ROOT / "reports" / "امارات" / "گزارش_تحلیلی_بازار_جوش_شیرین_امارات.html"
FA = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")
FA2EN = str.maketrans("۰۱۲۳۴۵۶۷۸۹٬٫", "0123456789,.")
esc = html.escape

# بخش‌هایی (Heading 1) که در نسخه‌ی عمومی حذف می‌شوند
DROP_SECTIONS = ("تحلیل فروش شرکت", "پاکت مصرفی")
# جمله/عبارت‌هایی که در نسخه‌ی عمومی از متن حذف می‌شوند (جایگزینی دقیق؛ اگر پیدا نشد اجرا خطا می‌دهد)
CUTS = [
    ("ارزش واحد ثبت‌شده در افغانستان (۴۹۴ تا ۵۰۰ دلار) حدود ۲٫۷ برابر ارزش واحد گمرک ایران (۱۸۱ تا ۱۸۹ دلار) و نزدیک دو برابر نرخ‌های فروش واقعی شرکت (۲۵۱ و ۲۸۶ دلار) است.",
     "ارزش واحد ثبت‌شده در افغانستان (۴۹۴ تا ۵۰۰ دلار) حدود ۲٫۷ برابر ارزش واحد گمرک ایران (۱۸۱ تا ۱۸۹ دلار) است."),
    ("ارزش‌های افغانستان فقط برای مقایسه ایران و پاکستان در یک مبنا مناسب‌اند و معیار قیمت فروش نیستند.",
     "ارزش‌های افغانستان فقط برای مقایسه ایران و پاکستان در یک مبنا مناسب‌اند."),
    ("هر ۲۲ سفارش دارای پرداخت گرید غذایی (Food) است و فروش ثبت‌شده گرید دامی صفر است. کاربرد نهایی خریدها مشخص نیست و ", ""),
    ("نخستین ناحیه فروش شرکت (۱٬۲۰۰ تن). ", ""),
    ("فراه ۵۰۰ تن فروش شناخته‌شده دارد. ", ""),
]
# اصلاح برآورد ۱۴۰۴ (تأیید کاربر، ۹ دی ۱۴۰۵): برآورد پایه‌ی docx سهم پاکستان را فقط برای سه ماه بهار حساب کرده بود (۵٬۶۸۹). با صادرات کل
# ۲۰۲۵ پاکستان (WITS، ۱٬۸۲۶) می‌شود ۴٬۶۱۱ + ۱٬۸۲۶ + ۸ = ۶٬۴۴۵ (۲۰٪ کمتر از ۸٬۱۰۵؛ ۱۷۷ گرم). ۵٬۶۸۹ «کف محتمل» شد، پس بازه‌ی ۵٬۷۰۰–۷٬۷۰۰ همان است.
_OLD_ROW = ('<tr><td>برآورد پایه</td><td>ایران دوازده ماه با میانگین ده ماه (۴٬۱۷۷ در گمرک ایران) و ضریب ۱٫۱۰ برای مبنای افغانستان (۴٬۶۱۱)، پاکستان و چین فقط بهار (۱٬۰۷۸)</td>'
            '<td class="num-cell">۵٬۶۸۹</td><td>۳۰٪ کمتر</td><td class="num-cell">۱۵۶</td></tr>')
FIXES = [
    ("برای ۱۴۰۴ سه برآورد محاسبه شده است: کف مستند ۴٬۵۵۹ تن، برآورد پایه ۵٬۶۸۹ تن و سقف",
     "برای ۱۴۰۴ چهار برآورد محاسبه شده است: کف مستند ۴٬۵۵۹ تن، کف محتمل ۵٬۶۸۹ تن، برآورد پایه ۶٬۴۴۵ تن و سقف"),
    (_OLD_ROW, _OLD_ROW.replace("برآورد پایه", "کف محتمل")
     + '<tr><td>برآورد پایه</td><td>ایران دوازده ماه مانند ردیف بالا (۴٬۶۱۱)، پاکستان کل سال ۲۰۲۵ میلادی (۱٬۸۲۶ در WITS) و چین بهار (۸)</td>'
       '<td class="num-cell">۶٬۴۴۵</td><td>۲۰٪ کمتر</td><td class="num-cell">۱۷۷</td></tr>'),
]
# پاراگراف‌هایی که در نسخه‌ی عمومی کلاً حذف می‌شوند (توضیح نقشه‌ی تصویری با نقاط فروش)
DROP_PARAS = ("موقعیت شهرها و مرزها از مرز رسمی کشور",)
# بندهای جمع‌بندی که محرمانه‌اند (نسخه‌ی عمومی)
DROP_BULLETS = ("فروش شرکت در سه مرز", "تمرکز خریداران بالاست", "بسته‌بندی خرده برای فروش")
# سطر جدول خلاصه که در نسخه‌ی عمومی حذف می‌شود
DROP_ROWS = ("عملکرد فروش شرکت",)
# ردیف‌های جدول «ناحیه | شواهد» که ستون دومشان عوض می‌شود (کپی عیناً از docx، بدون جمله‌ی فروش)
FORBIDDEN = ["۴٬۱۷۰", "۱۸٬۵۳۸", "۲۵۱", "۲۸۶", "سود ناخالص", "خریدار", "۲۲ سفارش", "سفارش‌های دارای پرداخت", "بهای هر تن", "۳۵۰ دلار", "پاکت", "فروش شرکت", "نرخ‌های فروش",
             "فروش شناخته", "ناحیه فروش", "۱٬۲۵۰", "۱٬۱۴۵", "۱٬۵۰۰ تن"]


def fa_num(s: str) -> str:
    s = re.sub(r"(?<=\d),(?=\d)", "٬", s)
    s = re.sub(r"(?<=\d)\.(?=\d)", "٫", s)
    return s.translate(FA)


def cell(s: str) -> str:
    return esc(s if re.search(r"[A-Za-z]", s) else fa_num(s))


def txt(s: str) -> str:
    return esc(s if re.search(r"[A-Za-z]", s) else s.translate(FA))


def nv(s: str) -> float:
    return float(re.sub(r"[^\d.\-]", "", s.translate(FA2EN).replace(",", "")))


def read_items(path: str):
    d = docx.Document(path)
    items = []
    for b in docx_blocks.iter_block_items(d):
        if isinstance(b, Paragraph):
            t = b.text.strip()
            if t:
                items.append({"k": "p", "style": b.style.name if b.style is not None else "", "text": t})
        elif isinstance(b, Table):
            rows = []
            for r in b.rows:
                seen, cells = set(), []
                for c in r.cells:
                    if id(c._tc) in seen:
                        continue
                    seen.add(id(c._tc))
                    cells.append(c.text.strip().replace("\n", " / "))
                rows.append(cells)
            items.append({"k": "t", "rows": rows})
    return items


def table_html(rows: list[list[str]]) -> str:
    ncol = max(len(r) for r in rows)
    head = "".join(f"<th>{cell(h)}</th>" for h in rows[0])
    body = []
    for r in rows[1:]:
        if len(r) == 1 and ncol > 1:
            body.append(f'<tr class="grp"><td colspan="{ncol}">{cell(r[0])}</td></tr>')
            continue
        hl = ' class="hl"' if r[0].strip().startswith("جمع") else ""
        tds = []
        for i, c in enumerate(r):
            numeric = i > 0 and re.fullmatch(r"[\d۰-۹\s,.٬٫%/—–\-−+()*]+", c.strip() or "—") is not None
            tds.append(f'<td class="num-cell">{cell(c)}</td>' if numeric else f"<td>{cell(c)}</td>")
        body.append(f"<tr{hl}>" + "".join(tds) + "</tr>")
    return f'<div class="table-wrap t-wrap"><table><thead><tr>{head}</tr></thead><tbody>{"".join(body)}</tbody></table></div>'


def bars_html(rows: list[list[str]], unit: str) -> str:
    vals = [nv(r[1]) for r in rows]
    mx = max(vals)
    out = ['<div class="bars">']
    for r, v in zip(rows, vals):
        out.append(f'<div class="brow"><span class="bl">{txt(r[0])}</span><span class="bb"><i style="width:{v / mx * 100:.1f}%"></i></span><span class="bv">{txt(r[1])} <small>{unit}</small></span></div>')
    out.append("</div>")
    return "\n".join(out)


def stack_html(cells: list[str]) -> str:
    segs = [c for c in cells if c.strip()]
    parts = []
    for i, c in enumerate(segs):
        m = re.match(r"^(.*?)\s+([۰-۹٫.]+)٪$", c.strip())
        name, pct = m.group(1), nv(m.group(2))
        parts.append(f'<span class="seg s{i}" style="flex:{pct}" title="{esc(c)}">{txt(name)} {txt(m.group(2))}٪</span>')
    return f'<div class="stack">{"".join(parts)}</div>'


CSS_EXTRA = """  .kpi-row.six{ grid-template-columns: repeat(3, 1fr); }
  @media (max-width:700px){ .kpi-row.six{ grid-template-columns: repeat(2, 1fr); } }
  .bars{ margin:14px 0 18px; }
  .bars .brow{ display:grid; grid-template-columns:150px 1fr 120px; gap:10px; align-items:center; margin:7px 0; }
  .bars .bl{ color:var(--ink-soft); }
  .bars .bb{ background:var(--line-soft); border-radius:6px; height:16px; overflow:hidden; display:block; }
  .bars .bb i{ display:block; height:100%; background:var(--petrol-500); border-radius:6px; }
  .bars .bv{ font-variant-numeric:tabular-nums; }
  .stack{ display:flex; height:38px; border-radius:9px; overflow:hidden; margin:6px 0 4px; }
  .stack .seg{ display:flex; align-items:center; justify-content:center; color:#fff; font-size:13px; white-space:nowrap; overflow:hidden; padding:0 6px; }
  .stack .s0{ background:var(--copper-500); } .stack .s1{ background:var(--petrol-700); } .stack .s2{ background:var(--petrol-500); } .stack .s3{ background:#7b8794; }
  tr.grp td{ background:var(--line-soft); font-weight:700; }
  .map-img{ margin:16px 0; text-align:center; } .map-img img{ max-width:100%; border-radius:12px; }
  @media (max-width:700px){ .bars .brow{ grid-template-columns:100px 1fr 90px; } }
"""


def main(docx_path: str, out_path: str, full: bool) -> None:
    items = read_items(docx_path)
    if not full:
        # حذف بخش‌های محرمانه (Heading 1 تا Heading 1 بعدی)
        kept, skip = [], False
        for x in items:
            if x["k"] == "p" and x["style"].startswith("Heading 1"):
                skip = any(k in x["text"] for k in DROP_SECTIONS)
            if not skip:
                kept.append(x)
        items = kept
        for x in items:  # حذف سطرهای جدول
            if x["k"] == "t":
                x["rows"] = [r for r in x["rows"] if not any(r and k in r[0] for k in DROP_ROWS)]
        # جایگزینی عبارت‌ها (هر مورد باید دقیقاً یک‌بار پیدا شود)
        for old, new in CUTS:
            hit = 0
            for x in items:
                if x["k"] == "p" and old in x["text"]:
                    x["text"] = x["text"].replace(old, new)
                    hit += 1
                elif x["k"] == "t":
                    for r in x["rows"]:
                        for j, c in enumerate(r):
                            if old in c:
                                r[j] = c.replace(old, new)
                                hit += 1
            assert hit == 1, f"عبارت {hit} بار پیدا شد: {old[:40]}"
        items = [x for x in items if not (x["k"] == "p" and (x["text"].startswith(DROP_PARAS) or (x["style"] == "List Paragraph" and x["text"].startswith(DROP_BULLETS))))]

    tables = [x for x in items if x["k"] == "t"]
    # سرصفحه: جدول ۱ = بنر، جدول ۲ = شاخص‌ها
    banner = tables[0]["rows"][0][0].split(" / ")
    assert len(banner) == 3, banner
    eyebrow, title, lead = banner[0].replace("•", "&middot;"), banner[1], banner[2]
    kpis = [c.split(" / ", 1) for c in tables[1]["rows"][0]]
    kpi_items = []
    for v, l in kpis:
        m = re.match(r"^(.*?)\s+(تن|سفارش)$", v)
        vv = f"{esc(m.group(1))} <small>{m.group(2)}</small>" if m else esc(v)
        kpi_items.append(f'<div class="kpi"><div class="v">{vv}</div><div class="l">{esc(l)}</div></div>')
    kpi_html = '<div class="kpi-row six">' + "".join(kpi_items) + "</div>"
    items = [x for x in items if x is not tables[0] and x is not tables[1]]

    body: list[str] = []
    st = {"sec": 0, "bullets": []}
    img = None
    if full:
        with zipfile.ZipFile(docx_path) as z:
            img = base64.b64encode(z.read("word/media/image1.png")).decode()

    def flush():
        if st["bullets"]:
            body.append('<ul class="pts">\n' + "\n".join(f"<li>{txt(x)}</li>" for x in st["bullets"]) + "\n</ul>")
            st["bullets"] = []

    for x in items:
        if x["k"] == "t":
            flush()
            rows = x["rows"]
            if len(rows) == 1 and all(" / " in c for c in rows[0]):  # ردیف شاخص‌ها (نسخه‌ی کامل)
                body.append('<div class="kpi-row six">' + "".join(f'<div class="kpi"><div class="v">{esc(a)}</div><div class="l">{esc(b)}</div></div>' for a, b in (c.split(" / ", 1) for c in rows[0])) + "</div>")
            elif len(rows) == 1 and re.search(r"٪", rows[0][0]):  # ترکیب سهم‌ها
                body.append(stack_html(rows[0]))
            elif len(rows[0]) == 3 and all(len(r) == 3 and not r[2] for r in rows):  # نام | عدد | (نمودار خالی)
                unit = "نفر" if "نفر" in "".join(esc(r[1]) for r in rows) or nv(rows[0][1]) > 1e6 else "تن"
                body.append(bars_html(rows, unit))
            else:
                body.append(table_html(rows))
            continue
        text, style = x["text"], x["style"]
        if style.startswith("Heading 1"):
            flush()
            if st["sec"]:
                body.append("</section>")
            st["sec"] += 1
            m = re.match(r"^([۰-۹]+)\.\s*(.*)$", text)
            num, name = (m.group(1), m.group(2)) if (m and full) else (fa_num(str(st["sec"])), (m.group(2) if m else text))
            body.append(f'<section id="s{st["sec"]}">\n<div class="sec-head"><span class="sec-num">{esc(num)}</span><h2>{esc(name)}</h2></div>')
            continue
        if style.startswith("Heading 2"):
            flush()
            body.append(f"<h3>{txt(text)}</h3>")
            continue
        if text.startswith("■"):  # راهنمای رنگ ترکیب سهم‌ها؛ نوار خودش برچسب دارد
            continue
        if style == "List Paragraph":
            st["bullets"].append(text)
            continue
        flush()
        body.append(f"<p>{txt(text)}</p>")
        if full and text.startswith("موقعیت شهرها و مرزها"):
            body.append(f'<div class="map-img"><img alt="نقشه‌ی بازار افغانستان" src="data:image/png;base64,{img}"></div>')
    flush()
    body.append("</section>")

    tpl = TEMPLATE.read_text(encoding="utf-8")
    head = tpl[: tpl.index('<div class="hero">')]
    head = re.sub(r"<title>.*?</title>", f"<title>{esc(title)}</title>", head, count=1, flags=re.S)
    head = head.replace("</style>", CSS_EXTRA + "</style>", 1)
    hero = (
        f'<div class="hero">\n  <div class="wrap">\n    <span class="eyebrow">{eyebrow}</span>\n'
        f'    <h1>{esc(title)}</h1>\n    <p class="lead">{esc(lead)}</p>\n    {kpi_html}\n  </div>\n</div>\n\n<main class="wrap">\n\n'
    )
    footer = '\n</main>\n\n<footer class="wrap">\n  <p>تحقیق و توسعه بازرگانی &middot; جوش شیرین پارس &middot; دسامبر ۲۰۲۶</p>\n</footer>\n\n</body>\n</html>\n'
    out = head + hero + "\n".join(body) + footer
    for old, new in FIXES:
        assert out.count(old) == 1, f"متن اصلاح پیدا نشد: {old[:60]}"
        out = out.replace(old, new)
    if not full:
        vis = re.sub(r"<style.*?</style>", "", out, flags=re.S)
        vis = re.sub(r"<[^>]+>", " ", vis)
        bad = [w for w in FORBIDDEN if w in vis]
        assert not bad, f"عبارت محرمانه در نسخه‌ی عمومی ماند: {bad}"
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    Path(out_path).write_text(out, encoding="utf-8")
    nt = sum(1 for b in body if b.startswith('<div class="table-wrap'))
    nb = sum(1 for b in body if b.startswith('<div class="bars') or b.startswith('<div class="stack'))
    print(f"{out_path}: {st['sec']} بخش، {nt} جدول، {nb} نمودار، نسخه={'کامل' if full else 'عمومی'}")


if __name__ == "__main__":
    a = [x for x in sys.argv[1:] if not x.startswith("--")]
    main(a[0], a[1], "--full" in sys.argv)
