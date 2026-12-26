"""نقشه‌ی تعاملی پاکستان را از داده‌ی «reports/نقشه‌های تعاملی/پاکستان» می‌سازد.

قالب: web/public/country-maps/tanzania.html (همان تم سایت). تفاوت‌ها: مبدأ ایرانی و کارخانه دو لایه‌ی جدا هستند،
هر مبدأ و کارخانه مستقیم تا مراکز مصرف هم مسیر دارد، مسیر مبدأهای ایرانی از دو تکه (تا مرز + از مرز) ساخته می‌شود،
و با «#شناسه» در نشانی می‌شود نقطه‌ی پیش‌فرض را عوض کرد (صفحه‌ی رقیب: ‎#khewra).

اجرا:  python -X utf8 scripts/build_pakistan_map.py
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "reports" / "نقشه‌های تعاملی" / "پاکستان"
TEMPLATE = ROOT / "web" / "public" / "country-maps" / "tanzania.html"
OUT = [ROOT / "web" / "public" / "country-maps" / "pakistan.html", SRC / "pakistan_map.html"]

# (متن قالب، متن تازه)؛ هرکدام باید دقیقاً یک بار در قالب باشد
EDITS = [
    ("--factory:#A52E4A;", "--factory:#A52E4A; --origin:#1F7A5C;"),
    ('<button class="chip" id="t-factory"', '<button class="chip" id="t-origin" aria-pressed="true"><span class="sw" style="background:var(--origin)"></span>مبدأهای ایرانی</button>\n  <button class="chip" id="t-factory"'),
    ("roads=DATA.roads;", "roads=DATA.roads, VIA=DATA.via||{};\nfor(const k in VIA){const [a,b]=k.split('|'),g=VIA[k];roads[k]=[...roads[a+'|'+g],...roads[g+'|'+b]];}"),
    ("const layers={factory:true,", "const layers={origin:true,factory:true,"),
    ("const relType=d=>!CONS?true:(selType==='F'?d.t!=='market':d.t==='market');\nconst dd=d=>selType==='F'?dist[sel][d.id]:gdist[sel][d.id];",
     "const dd=d=>((selType==='F'?dist:gdist)[sel]||{})[d.id];\nconst relType=d=>dd(d)!=null;\nconst viaOf=id=>VIA[sel+'|'+id]?'از '+Did[VIA[sel+'|'+id]].short:'مستقیم';"),
    ("let sel=META.defaultFactory||F[0].id,", "const HS=location.hash.slice(1);\nlet sel=Fid[HS]?HS:META.defaultFactory,"),
    (".attr('fill','var(--factory)')", ".attr('fill',o.org?'var(--origin)':'var(--factory)')"),
    ("const vis=m=>layers[m.kind];", "const vis=m=>layers[m.o.org?'origin':m.kind];"),
    ("['factory','port','border','market'].forEach(k=>{", "['origin','factory','port','border','market'].forEach(k=>{"),
    ("<div class=\"sub\">درجه‌ی اعتبار ظرفیت: ${f.capq}</div>", "<div class=\"sub\">اعتبار: ${f.capq}</div>"),
    ("برای دیدن فاصله‌ی این مرکز، یک بندر یا مرز ورودی را انتخاب کنید.", "از نقطه‌ی انتخاب‌شده تا اینجا مسیری در این نقشه نیست."),
    ("کیلومتر</b> (جاده)</div>`;", "کیلومتر</b> (${viaOf(d.id)})</div>`;"),
    ("${(META.labels&&META.labels.capTitle)||'ظرفیت بی‌کربنات'}", "${f.capT||'ظرفیت بی‌کربنات'}"),
    ("${(META.labels&&META.labels.gradesTitle)||'گریدها'}", "${f.grT||'گریدها'}"),
    ("<td class=\"mode\">${modeOf(km(m))}</td></tr>`).join('');\n  return", "<td class=\"mode\">${viaOf(d.id)}</td></tr>`).join('');\n  return"),
    ("<table><thead><tr><th>مقصد</th><th class=\"n\">کیلومتر</th><th>حالت پیشنهادی</th></tr></thead><tbody>${rows}", "<table><thead><tr><th>مقصد</th><th class=\"n\">کیلومتر</th><th>مسیر</th></tr></thead><tbody>${rows}"),
    ("<td class=\"n\">${fa(km(m))}</td><td class=\"mode\">${modeOf(km(m))}</td></tr>`).join('');\n    head", "<td class=\"n\">${fa(km(m))}</td><td class=\"mode\">${VIA[x.id+'|'+g.id]?'از '+Did[VIA[x.id+'|'+g.id]].short:'مستقیم'}</td></tr>`).join('');\n    head"),
    ("<tr><th>مبدأ</th><th class=\"n\">کیلومتر</th><th>حالت پیشنهادی</th></tr>", "<tr><th>مبدأ</th><th class=\"n\">کیلومتر</th><th>مسیر</th></tr>"),
    ("(CONS?['port','border']:['port','border','market']).forEach(t=>{", "['port','border','market'].forEach(t=>{"),
    ("const min=Math.min(...vals);", "const min=-1;"),
    ("${fa(km(vals[i]))}</td>`).join('')}</tr>`;\n    });", "${vals[i]==null?'—':fa(km(vals[i]))}</td>`).join('')}</tr>`;\n    });"),
    ("const gates=D.filter(d=>d.t!=='market'),", "const gates=D.filter(d=>gdist[d.id]),"),
]


def build() -> str:
    t = TEMPLATE.read_text(encoding="utf-8").replace("\r\n", "\n")
    for old, new in EDITS:
        assert t.count(old) == 1, (t.count(old), old)
        t = t.replace(old, new)
    meta = json.loads((SRC / "pakistan_map_meta.json").read_text(encoding="utf-8"))
    for name, obj in (("GEO", json.loads((SRC / "pakistan_map_geo.json").read_text(encoding="utf-8"))),
                      ("DATA", json.loads((SRC / "pakistan_map_data.json").read_text(encoding="utf-8"))), ("META", meta)):
        js = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
        t, n = re.subn(rf"^const {name}=.*$", lambda _: f"const {name}={js};", t, count=1, flags=re.M)
        assert n == 1, name
    t = re.sub(r"<title>.*?</title>", f"<title>{meta['title']}</title>", t, count=1)
    assert "تانزانیا" not in re.sub(r"^const GEO=.*$", "", t, flags=re.M)
    return t


if __name__ == "__main__":
    html = build()
    for p in OUT:
        p.write_text(html, encoding="utf-8", newline="\n")
    print(f"نقشه: {len(html.encode()) // 1024} کیلوبایت")
