"""گزارش تحلیلی بازار پاکستان: HTML خود کاربر → HTML با قالب مشترک گزارش‌های پلتفرم (CSS گزارش امارات).

متن، جدول‌ها و پنج نمودار SVG عیناً از فایل کاربر می‌آید. تفاوت‌ها: ارقام فارسی می‌شوند، رنگ نمودارها به پالت قالب می‌رود، نقشه‌ی تعاملی
(scripts/build_pakistan_map.py؛ اول آن را اجرا کنید) در بخش ۸ می‌نشیند، و دو اصلاح متنی FIXES (ترتیب تأمین‌کنندگان؛ جمله‌ی ارجاع به نقشه).
همان دو اصلاح در نسخه‌ی Word دانلودی هم اعمال می‌شود.

اجرا:  python scripts/build_pakistan_report_html.py <in.html> <in.docx> <out.html> <out.docx>
"""
from __future__ import annotations

import html
import re
import sys
from pathlib import Path

import docx

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE = ROOT / "reports" / "امارات" / "گزارش_تحلیلی_بازار_جوش_شیرین_امارات.html"
MAP_HTML = ROOT / "web" / "public" / "country-maps" / "pakistan.html"
FA = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")
FIXES = [
    ("تایلند (13.7٪) و چین (15.4٪) هستند", "چین (15.4٪) و تایلند (13.7٪) هستند"),
    ("در نقشه‌ی تعاملی همراه این گزارش نیز دیده می‌شود", "نقاط و مسیرها در نقشه‌ی همین بخش دیده می‌شود"),
]
KEEP = ["PSS 10-1979"]  # شماره‌ی استاندارد؛ ارقامش لاتین می‌ماند
COLORS = {"#1f6f8b": "#2A5860", "#e07a2f": "#C9762E", "#4a9d6b": "#2F7D5A", "#5c6b7d": "#4B5A61", "#e3e9f0": "#EDE7DA"}
MAP_CAPTION = "نقشه‌ی تعاملی مبدأهای ایرانی، مرزها، بنادر، کارخانه‌ها و مراکز مصرف پاکستان (داده‌ی نقشه: OpenStreetMap)"
CSS_EXTRA = """  .kpi-row.five{ grid-template-columns: repeat(5, 1fr); }
  @media (max-width:900px){ .kpi-row.five{ grid-template-columns: repeat(2, 1fr); } }
  tbody td:first-child{ white-space:normal; min-width:110px; }
  .num-cell, .kpi .v, .sec-num{ font-family:Vazirmatn,Tahoma,sans-serif !important; }
  .chart-box svg{ display:block; width:100%; height:auto; }
  .chart-box svg text{ font-family:Vazirmatn,Tahoma,sans-serif !important; }
"""


def fa_digits(t: str) -> str:
    def rep(m: re.Match) -> str:
        s = re.sub(r"(?<=\d),(?=\d)", "٬", m.group(0))
        return re.sub(r"(?<=\d)\.(?=\d)", "٫", s).translate(FA)
    parts = re.split("(" + "|".join(map(re.escape, KEEP)) + ")", t)
    return "".join(p if p in KEEP else re.sub(r"(?<![A-Za-z0-9])(?<![A-Za-z]-)\d+(?:[.,]\d+)*(?![A-Za-z0-9])", rep, p) for p in parts)


def fix_text(s: str) -> str:
    for old, new in FIXES:
        assert s.count(old) == 1, (s.count(old), old)
        s = s.replace(old, new)
    return s


def main(src_html: str, src_docx: str, out_html: str, out_docx: str) -> None:
    raw = fix_text(Path(src_html).read_text(encoding="utf-8"))
    body = raw[raw.index("<body>") + 6: raw.index("</body>")]
    title = re.search(r"<h1>(.*?)</h1>", body, re.S).group(1)
    sub = re.search(r'<div class="sub">(.*?)</div>', body, re.S).group(1)
    kpis = re.findall(r"<div><b>(.*?)</b><span>(.*?)</span></div>", body[body.index('class="kpi"'): body.index("<h2>")], re.S)
    assert len(kpis) == 5
    main_part = body[body.index("<h2>"): body.rindex("</div>")]

    # نمودارها و جدول‌ها و جعبه‌ها به کلاس‌های قالب
    for a, b in COLORS.items():
        main_part = main_part.replace(a, b)
    main_part = re.sub(r"<svg.*?</svg>", lambda m: f'<div class="chart-box">{m.group(0)}</div>', main_part, flags=re.S)
    main_part = main_part.replace("<table>", '<div class="table-wrap t-wrap"><table>').replace("</table>", "</table></div>")
    main_part = main_part.replace("<td class=l>جمع", '<td class=l data-sum>جمع')
    main_part = re.sub(r"<tr>(<td[^>]*data-sum)", r'<tr class="hl">\1', main_part).replace(" data-sum", "")
    main_part = re.sub(r"<td>([\d\s,.٪%/–—-]+)</td>", r'<td class="num-cell">\1</td>', main_part)
    main_part = re.sub(r'<div class="note">(.*?)</div>', r'<div class="callout copper"><p>\1</p></div>', main_part, flags=re.S)
    main_part = re.sub(r'<div class="est">(.*?)</div>', r'<div class="callout"><p>\1</p></div>', main_part, flags=re.S)
    main_part = main_part.replace('<p class="cap">', '<p class="src">')
    main_part = re.sub(r"<ul>", '<ul class="pts">', main_part)

    # نقشه‌ی تعاملی (scripts/build_pakistan_map.py)؛ نسخه‌ی Word همان تصویر ثابت کاربر را دارد
    srcdoc = html.escape(MAP_HTML.read_text(encoding="utf-8"), quote=True)
    fig = (f'<figure><iframe title="{MAP_CAPTION}" loading="lazy" style="width:100%;height:900px;border:0;border-radius:12px;background:#fff" '
           f'srcdoc="{srcdoc}"></iframe><figcaption>{MAP_CAPTION}</figcaption></figure>')
    i = main_part.index("<h3>مسیرها و فاصله‌ها</h3>")
    j = main_part.index("</p>", i) + 4
    main_part = main_part[:j] + "@@MAP@@" + main_part[j:]

    # بخش‌ها
    secs = re.split(r"<h2>(.*?)</h2>", main_part)[1:]
    out = []
    for k in range(0, len(secs), 2):
        n = k // 2 + 1
        name = re.sub(r"^\d+\.\s*", "", secs[k])
        out.append(f'<section id="s{n}">\n<div class="sec-head"><span class="sec-num">{n}</span><h2>{name}</h2></div>\n{secs[k + 1]}\n</section>')
    kpi_html = "".join(
        '<div class="kpi"><div class="v">' + re.sub(r"\s*تن$", " <small>تن</small>", v) + f'</div><div class="l">{l}</div></div>' for v, l in kpis)
    content = (
        f'<div class="hero">\n  <div class="wrap">\n    <span class="eyebrow">تحقیقات بازار صادراتی &middot; کد تعرفه 283630 &middot; جوش شیرین (بی‌کربنات سدیم)</span>\n'
        f'    <h1>{title}</h1>\n    <p class="lead">{sub}</p>\n    <div class="kpi-row five">{kpi_html}</div>\n  </div>\n</div>\n\n<main class="wrap">\n\n'
        + "\n".join(out)
        + '\n</main>\n\n<footer class="wrap">\n  <p>تحقیق و توسعه بازرگانی &middot; جوش شیرین پارس &middot; دسامبر 2026</p>\n</footer>\n\n</body>\n</html>\n')
    # فقط متن بین تگ‌ها فارسی می‌شود، نه صفت‌ها
    content = "".join(p if p.startswith("<") else fa_digits(p) for p in re.split(r"(<[^>]+>)", content)).replace("@@MAP@@", fig)

    tpl = TEMPLATE.read_text(encoding="utf-8")
    head = tpl[: tpl.index('<div class="hero">')]
    head = re.sub(r"<title>.*?</title>", f"<title>{title}</title>", head, count=1, flags=re.S).replace("</style>", CSS_EXTRA + "</style>", 1)
    Path(out_html).write_text(head + content, encoding="utf-8", newline="\n")

    # راستی‌آزمایی: همان متن و همان ارقام
    def words(s: str) -> list[str]:
        s = re.sub(r"<style.*?</style>", "", s, flags=re.S)
        s = re.sub(r"<[^>]+>", " ", s).translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٬٫", "0123456789,."))
        return s.split()
    a, b = words(body[body.index("<h2>"):]), words(content[content.index("<main"): content.index("</main>")].replace(fig, ""))
    strip = lambda ws: [w for w in ws if not re.fullmatch(r"\d+\.?", w)]
    assert strip(a) == strip(b), next((x, y) for x, y in zip(strip(a), strip(b)) if x != y)

    d = docx.Document(src_docx)
    done = 0
    for p in d.paragraphs:
        for r in p.runs:
            for old, new in FIXES:
                if old in r.text:
                    r.text = r.text.replace(old, new)
                    done += 1
    assert done == len(FIXES), done
    d.core_properties.last_modified_by = ""
    d.save(out_docx)
    print(f"{len(out)} بخش، {content.count('<table>')} جدول، {content.count('<svg')} نمودار، HTML {Path(out_html).stat().st_size // 1024} کیلوبایت")


if __name__ == "__main__":
    main(*sys.argv[1:5])
