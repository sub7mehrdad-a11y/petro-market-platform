"""گزارش جامع تحلیلی تانزانیا: docx کاربر → HTML خودبسنده (همان سیستم طراحی گزارش‌های امارات/کویت/عربستان).

متن عیناً از docx می‌آید. تفاوت‌ها: «منابع» که زیرعنوان بخش ۱۰ بود، بخش ۱۱ می‌شود؛ برچسب‌های «یافته/رقابت/فرصت/ریسک…» با پاراگراف
بعدشان کارت می‌شوند؛ ستاره‌ی جدول واردات و ارقام دست‌نخورده می‌مانند. جدول‌ها از خود docx؛ شش نمودار از روی جدول‌های همان
گزارش (docx تصویر ندارد و فقط عنوان نمودارها را نگه داشته)؛ نقشه‌ی تعاملی خودبسنده (iframe srcdoc) به‌جای تصویر نمونه‌ی بخش ۹.
قالب (CSS) از گزارش امارات گرفته می‌شود.

اجرا:  python scripts/build_tanzania_report_html.py <docx> <map.html> <out.html>
"""
from __future__ import annotations

import html
import json
import re
import sys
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

# برچسب‌های کارت‌ها در docx (پاراگراف کوتاه + پاراگراف بعدش)؛ مقدار = کلاس رنگ برچسب
LABELS = {"یافته": "", "رقابت": "", "ایران": "", "درآمد": "", "نان و آرد": "", "شهرنشینی": "",
          "کنیا مرکز منطقه است": "", "مالاوی مشکوک است": "", "فرصت": "good", "ریسک": "bad"}
# عنوان نمودارها که در docx جای تصویر را نگه داشته‌اند (به‌ترتیب)
CAPTIONS = [("chImp", "واردات گزارش‌شده‌ی تانزانیا در برابر صادرات گزارش‌شده‌ی شرکا", 360),
            ("chSup", "سهم تأمین‌کنندگان از واردات ۲۰۲۵", 300),
            ("chPc", "سرانه‌ی خالص مصرف جوش شیرین", 320),
            ("chScen", "سناریوهای مصرف جوش شیرین", 300),
            ("chSeg", "برآورد مرکزی نظری هر بخش", 280),
            ("chCif", "قیمت CIF ثبت‌شده‌ی چین و هند", 300)]
MAP_CAPTION = "نمونه‌ی خروجی نقشه‌ی تعاملی"


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("‌", "").replace("ي", "ی").replace("ك", "ک")).strip()


def fa_num(s: str) -> str:
    s = re.sub(r"(?<=\d),(?=\d)", "٬", s)
    s = re.sub(r"(?<=\d)\.(?=\d)", "٫", s)
    return s.translate(FA)


def cell(s: str) -> str:
    # سلول‌های دارای حروف لاتین (نام منبع/کد) دست‌نخورده؛ بقیه ارقام فارسی
    return esc(s if re.search(r"[A-Za-z]", s) else fa_num(s))


def nv(s: str) -> float:
    return float(re.sub(r"[^\d.\-]", "", s.translate(FA2EN).replace(",", "")))


def table_html(rows: list[list[str]]) -> str:
    head = "".join(f"<th>{cell(h)}</th>" for h in rows[0])
    body = []
    for r in rows[1:]:
        hl = ' class="hl"' if r[0].strip() in ("جمع", "میانگین", "تانزانیا") else ""
        tds = []
        for i, c in enumerate(r):
            numeric = i > 0 and re.fullmatch(r"[\d۰-۹\s,.٬٫%/—–\-−+()*]+", c.strip() or "—") is not None
            tds.append(f'<td class="num-cell">{cell(c)}</td>' if numeric else f"<td>{cell(c)}</td>")
        body.append(f"<tr{hl}>" + "".join(tds) + "</tr>")
    return f'<div class="table-wrap t-wrap"><table><thead><tr>{head}</tr></thead><tbody>{"".join(body)}</tbody></table></div>'


def read_items(path: str) -> list[dict]:
    d = docx.Document(path)
    items: list[dict] = []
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


def main(docx_path: str, map_path: str, out_path: str) -> None:
    items = read_items(docx_path)
    tables = [x["rows"] for x in items if x["k"] == "t"]
    assert len(tables) == 12, f"انتظار ۱۲ جدول، {len(tables)} پیدا شد"

    # ---------- داده‌ی نمودارها (از جدول‌های خود گزارش)
    t_imp, t_sup, t_pc, t_sc, t_dia, t_seg, t_cost = tables[0], tables[2], tables[4], tables[5], tables[6], tables[7], tables[10]
    imp_rows = t_imp[1:]
    sup_rows = [r for r in t_sup[1:] if r[0].strip() != "جمع"]
    central = lambda s: nv(re.search(r"مرکزی\s*([۰-۹٬٫.,]+)", s).group(1))  # noqa: E731
    rng = [nv(x) for x in re.findall(r"[۰-۹٬٫.,]+", t_sc[3][3])]  # «۳٬۶۶۹ تا ۴٬۶۹۹»
    assert len(rng) == 2, t_sc[3]
    cn = next(r for r in t_sup[1:] if r[0] == "چین")
    inn = next(r for r in t_sup[1:] if r[0] == "هند")
    D = {
        "imp": {"yrs": [r[0] for r in imp_rows], "tz": [nv(r[1]) for r in imp_rows], "mir": [nv(r[4]) for r in imp_rows]},
        "sup": {"l": [r[0] for r in sup_rows], "v": [nv(r[1]) for r in sup_rows]},
        "pc": {"l": [r[0] for r in t_pc[1:]], "v": [nv(r[4]) for r in t_pc[1:]]},
        "sc": {"l": ["حد پایین", "کمینه‌ی محدوده", "برآورد مرجع", "بیشینه‌ی محدوده", "تصویر کنیا"],
               "v": [nv(t_sc[1][3]), rng[0], nv(t_sc[2][3]), rng[1], nv(t_sc[4][3])]},
        "seg": {"l": ["خوراک دام", "صنایع غذایی", "خانگی، صنعتی و سایر", "دیالیز (خارج از کد)"],
                "v": [central(t_seg[1][2]), central(t_seg[2][2]), nv(t_seg[3][2]), central(next(r for r in t_dia if r[0].startswith("نیاز نظری"))[1])]},
        "cif": {"l": ["چین (ثبت‌شده)", "هند (ثبت‌شده)"] + [f"پارس با کرایه‌ی {fa_num(str(int(nv(r[0]))))}" for r in t_cost[1:]],
                "v": [nv(cn[4]), nv(inn[4])] + [nv(r[1]) for r in t_cost[1:]]},
    }
    # راستی‌آزمایی: جمع تأمین‌کنندگان = واردات ۲۰۲۵ (آخرین ردیف جدول واردات)
    assert abs(sum(D["sup"]["v"]) - D["imp"]["tz"][-1]) < 1, (sum(D["sup"]["v"]), D["imp"]["tz"][-1])

    # ---------- سرصفحه
    eyebrow = items[1]["text"].replace("·", "&middot;")
    title = items[2]["text"]
    lead = items[3]["text"]
    meta = [m.strip() for m in re.split(r"(?=کد HS:|پایه‌ی زمانی:|منابع اصلی:)", items[4]["text"]) if m.strip()]
    # شش شاخص: جفت‌های (مقدار، برچسب) پشت‌سرهم؛ بعدشان شماره‌ی بخش ۱ می‌آید (مقدار ۳۳۳ و ۷۳ هم فقط‌عددند، پس تعداد ثابت است)
    kpis = [(items[5 + 2 * k]["text"], items[6 + 2 * k]["text"]) for k in range(6)]
    i = 17
    assert items[i]["text"] == "۱" and items[i + 1]["style"].startswith("Heading 2"), items[i : i + 2]
    kpi_items = []
    for v, l in kpis:
        m = re.match(r"^(.*?)\s+(تن|گرم|دلار)$", v)
        vv = f"{esc(m.group(1))} <small>{m.group(2)}</small>" if m else esc(v)
        kpi_items.append(f'<div class="kpi"><div class="v">{vv}</div><div class="l">{esc(l)}</div></div>')
    kpi_html = '<div class="kpi-row six">' + "".join(kpi_items) + "</div>"

    # ---------- بدنه
    body: list[str] = []
    state = {"sec": 0, "bullets": [], "cards": [], "label": None, "chart": 0, "map": False, "src": False}
    srcs: list[str] = []
    pending_num = None
    cap_i = 0
    map_html = Path(map_path).read_text(encoding="utf-8")

    def flush_bullets():
        if state["bullets"]:
            body.append('<ul class="pts">\n' + "\n".join(f"<li>{esc(x)}</li>" for x in state["bullets"]) + "\n</ul>")
            state["bullets"] = []

    def flush_cards():
        if state["cards"]:
            body.append('<div class="cards">\n' + "\n".join(state["cards"]) + "\n</div>")
            state["cards"] = []

    def flush():
        flush_bullets()
        flush_cards()

    def open_section(num: str, name: str):
        flush()
        if state["sec"]:
            body.append("</section>")
        state["sec"] += 1
        body.append(f'<section id="s{state["sec"]}">\n<div class="sec-head"><span class="sec-num">{esc(num)}</span><h2>{esc(name)}</h2></div>')

    for x in items[i:]:
        if x["k"] == "t":
            flush()
            body.append(table_html(x["rows"]))
            continue
        text, style = x["text"], x["style"]
        if re.fullmatch(r"[۰-۹]+", text):
            pending_num = text
            continue
        if style.startswith("Heading 2"):
            open_section(pending_num or fa_num(str(state["sec"] + 1)), text)
            pending_num = None
            continue
        if style.startswith("Heading 3"):
            if text == "منابع":
                open_section(fa_num(str(state["sec"] + 1)), text)
                state["src"] = True
            else:
                flush()
                body.append(f"<h3>{esc(text)}</h3>")
            continue
        if state["src"]:
            srcs.append(text)
            continue
        if state["label"] is not None:  # متن کارت
            lab = state["label"]
            state["label"] = None
            state["cards"].append(f'<div class="card"><span class="tag {LABELS[lab]}">{esc(lab)}</span><p>{esc(text)}</p></div>'.replace('class="tag "', 'class="tag"'))
            continue
        if text in LABELS and style == "Body Text":
            flush_bullets()
            state["label"] = text
            continue
        flush_cards()
        if style == "Compact":
            state["bullets"].append(text)
            continue
        flush_bullets()
        if cap_i < len(CAPTIONS) and norm(text).startswith(norm(CAPTIONS[cap_i][1])):
            cid, _, h = CAPTIONS[cap_i]
            cap_i += 1
            state["chart"] += 1
            body.append(f'<div class="chart-box"><div class="chart-h" style="height:{h}px"><canvas id="{cid}"></canvas></div><div class="cap">نمودار {fa_num(str(state["chart"]))}: {esc(text)}</div></div>')
            continue
        if norm(text).startswith(norm(MAP_CAPTION)):
            cap = "نقشه‌ی تعاملی" + text[len(MAP_CAPTION):]
            srcdoc = html.escape(map_html, quote=True)
            body.append(f'<div class="map-box"><iframe title="نقشه‌ی تعاملی لجستیک بازار جوش شیرین تانزانیا" loading="lazy" style="width:100%;height:760px;border:0;border-radius:12px;background:#fff" srcdoc="{srcdoc}"></iframe><div class="cap">{esc(cap)}</div></div>')
            state["map"] = True
            continue
        body.append(f"<p>{esc(text)}</p>")
    flush()
    if srcs:
        body.append('<ol class="srcs">\n' + "\n".join(f'<li><span class="n">{fa_num(str(n))}</span>{esc(s)}</li>' for n, s in enumerate(srcs, 1)) + "\n</ol>")
    body.append("</section>")
    assert cap_i == len(CAPTIONS), f"عنوان نمودار پیدا نشد: {CAPTIONS[cap_i][1] if cap_i < len(CAPTIONS) else ''}"
    assert state["map"], "عنوان نقشه پیدا نشد"

    tpl = TEMPLATE.read_text(encoding="utf-8")
    head = tpl[: tpl.index('<div class="hero">')]
    head = re.sub(r"<title>.*?</title>", f"<title>{esc(title)}</title>", head, count=1, flags=re.S)
    head = head.replace("</style>", "  .kpi-row.six{ grid-template-columns: repeat(3, 1fr); }\n  @media (max-width:700px){ .kpi-row.six{ grid-template-columns: repeat(2, 1fr); } }\n</style>", 1)
    hero = (
        f'<div class="hero">\n  <div class="wrap">\n    <span class="eyebrow">{eyebrow}</span>\n'
        f'    <h1>{esc(title)}</h1>\n    <p class="lead">{esc(lead)}</p>\n'
        f'    <div class="meta">{"".join(f"<span>{esc(m)}</span>" for m in meta)}</div>\n    {kpi_html}\n  </div>\n</div>\n\n<main class="wrap">\n\n'
    )
    date_line = next((m for m in meta if "۱۴۰۵" in m), meta[0]).replace("تاریخ تنظیم:", "").strip()
    footer = f'\n</main>\n\n<footer class="wrap">\n  <p>تحقیق و توسعه بازرگانی &middot; جوش شیرین پارس &middot; {esc(date_line)}</p>\n</footer>\n\n'
    script = SCRIPT.replace("__DATA__", json.dumps(D, ensure_ascii=False))
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    Path(out_path).write_text(head + hero + "\n".join(body) + footer + script, encoding="utf-8")
    ntab = sum(1 for b in body if b.startswith('<div class="table-wrap'))
    print(f"{out_path}: {state['chart']} نمودار، {ntab} جدول، {state['sec']} بخش، {len(srcs)} منبع، {len(kpis)} شاخص، نقشه={'بله' if state['map'] else 'خیر'}")


SCRIPT = r"""<script src="https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js"></script>
<script>
(function(){
  "use strict";
  var D = __DATA__;
  var FA = "۰۱۲۳۴۵۶۷۸۹";
  function toFa(n){ return String(n).replace(/[0-9]/g, function(d){ return FA[+d]; }); }
  function fmt(n){ return toFa(Number(n).toLocaleString("en-US").replace(/,/g, "٬")); }
  function fmt1(n){ return toFa(String(n).replace(".", "٫")); }
  function cssVar(name){ return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  var charts = [];
  function colors(){
    return { ink: cssVar('--ink-soft'), grid: cssVar('--line-soft'), petrol: cssVar('--petrol-500'), petrolDark: cssVar('--petrol-700'),
             copper: cssVar('--copper-500'), bad: cssVar('--bad'), good: cssVar('--good') };
  }
  function tip(fn){ return { rtl: true, textDirection: 'rtl', callbacks: { label: fn } }; }
  function el(id){ return document.getElementById(id); }
  function mk(id, cfg){ if (el(id)) charts.push(new Chart(el(id), cfg)); }

  function build(){
    var c = colors();
    Chart.defaults.font.family = "Vazirmatn, Tahoma, sans-serif"; Chart.defaults.color = c.ink; Chart.defaults.borderColor = c.grid;
    charts.forEach(function(ch){ ch.destroy(); }); charts = [];
    var axY = { grid: { color: c.grid }, ticks: { color: c.ink, callback: function(v){ return fmt(v); } } };
    function hbar(id, labels, vals, cols, unit, title, dec){
      mk(id, { type: 'bar',
        data: { labels: labels, datasets: [{ data: vals, backgroundColor: cols, borderRadius: 5 }] },
        options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: tip(function(x){ return (dec ? fmt1(x.parsed.x) : fmt(x.parsed.x)) + ' ' + unit; }) },
          scales: { x: { grid: { color: c.grid }, ticks: { color: c.ink, callback: function(v){ return dec ? fmt1(v) : fmt(v); } }, title: { display: true, text: title, color: c.ink } },
                    y: { grid: { display: false }, ticks: { color: c.ink } } } } });
    }

    // ۱) واردات گزارش‌شده‌ی تانزانیا در برابر صادرات گزارش‌شده‌ی شرکا
    var I = D.imp;
    mk('chImp', { type: 'bar',
      data: { labels: I.yrs, datasets: [
        { label: 'واردات گزارش‌شده‌ی تانزانیا', data: I.tz, backgroundColor: c.copper, borderRadius: 4 },
        { label: 'صادرات گزارش‌شده‌ی شرکا', data: I.mir, backgroundColor: c.petrolDark, borderRadius: 4 } ] },
      options: { responsive: true, maintainAspectRatio: false,
        plugins: { legend: { rtl: true, labels: { usePointStyle: true, color: c.ink } }, tooltip: tip(function(x){ return x.dataset.label + ': ' + fmt(x.parsed.y) + ' تن'; }) },
        scales: { x: { grid: { display: false }, ticks: { color: c.ink } }, y: Object.assign({ title: { display: true, text: 'تن', color: c.ink } }, axY) } } });

    // ۲) تأمین‌کنندگان ۲۰۲۵
    hbar('chSup', D.sup.l, D.sup.v, [c.copper, c.petrolDark, c.petrol, c.petrol + 'AA', c.petrol + '88', c.petrol + '55'], 'تن', 'تن (۲۰۲۵)');
    // ۳) سرانه‌ی خالص مصرف همسایگان (تانزانیا پررنگ)
    hbar('chPc', D.pc.l, D.pc.v, D.pc.l.map(function(n){ return n === 'تانزانیا' ? c.copper : c.petrol; }), 'گرم در سال', 'گرم برای هر نفر در سال', true);
    // ۴) سناریوهای مصرف
    hbar('chScen', D.sc.l, D.sc.v, [c.petrol, c.petrolDark, c.copper, c.petrolDark, c.bad + '99'], 'تن در سال', 'تن در سال');
    // ۵) بخش‌های مصرف (برآورد مرکزی نظری)
    hbar('chSeg', D.seg.l, D.seg.v, [c.petrol, c.petrolDark, c.copper, c.good], 'تن در سال', 'تن در سال (برآورد مرکزی نظری)');
    // ۶) CIF چین و هند در برابر پارس با سه فرض کرایه
    hbar('chCif', D.cif.l, D.cif.v, [c.petrolDark, c.petrol, c.copper + '99', c.copper, c.bad], 'دلار بر تن', 'دلار بر تن (CIF دارالسلام)');
  }
  build();
  if (window.matchMedia){ window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', build); }
})();
</script>

</body>
</html>
"""

if __name__ == "__main__":
    main(*sys.argv[1:4])
