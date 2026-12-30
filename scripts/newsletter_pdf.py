"""
PDF دوصفحه‌ای خبرنامه‌ی هفتگی → data/newsletter/weekly.pdf + weekly.json. ربات تلگرام سایت (web/lib/bot) شنبه ساعت ۹ همین فایل را می‌فرستد.

بدون هوش مصنوعی و بدون شبکه؛ فقط data/*.json. در کار روزانه‌ی گیت‌هاب اجرا می‌شود ولی فقط جمعه و شنبه (وقت تهران) فایل می‌سازد
(--force: هر روز). فقط داده‌ی عمومی؛ داده‌ی فروش هرگز در مخزن نیست.
"""
import json
import os
import sys
from datetime import datetime, timedelta, timezone
from xml.sax.saxutils import escape

from reportlab.lib.colors import HexColor, white
from reportlab.lib.enums import TA_CENTER, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from weekly_report_data import TRANSIT_TOPIC, _load, build_price_tables, recent_news
from weekly_report_pdf import _register_fonts, fa, fa_wrapped

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "newsletter")
NAVY, BLUE, SOFT, LINE, INK, MUTED = (HexColor(c) for c in ("#1D4A70", "#286DA6", "#F1F7FD", "#D2DEEB", "#263B50", "#52687D"))
IMPACT = {"opportunity": ("فرصت", "#176C4C"), "threat": ("تهدید", "#A52E4A")}
COUNTRY = {"China": "چین", "Turkey": "ترکیه", "Turkey (Intratec)": "ترکیه", "India": "هند", "Brazil": "برزیل", "USA": "آمریکا", "Germany": "آلمان",
           "Australia": "استرالیا", "Singapore": "سنگاپور", "Canada": "کانادا", "Japan": "ژاپن", "Russia": "روسیه"}
G_MONTHS = ["ژانویه", "فوریه", "مارس", "آوریل", "مه", "ژوئن", "ژوئیه", "اوت", "سپتامبر", "اکتبر", "نوامبر", "دسامبر"]
J_MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"]
WIDTH = A4[0] - 30 * mm


def digits(s):
    return str(s).translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))


def num(v, d=0):
    return digits(f"{v:,.{d}f}").replace(",", "٬").replace(".", "٫")


def jalali(d):
    """تاریخ میلادی → «۸ دی ۱۴۰۵» (الگوریتم ۳۳ساله؛ برای سال‌های جاری دقیق است)."""
    g_days = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]
    gy2 = d.year + 1 if d.month > 2 else d.year
    days = 355666 + 365 * d.year + (gy2 + 3) // 4 - (gy2 + 99) // 100 + (gy2 + 399) // 400 + d.day + g_days[d.month - 1]
    jy = -1595 + 33 * (days // 12053)
    days %= 12053
    jy += 4 * (days // 1461)
    days %= 1461
    if days > 365:
        jy += (days - 1) // 365
        days = (days - 1) % 365
    jm, jd = (1 + days // 31, 1 + days % 31) if days < 186 else (7 + (days - 186) // 30, 1 + (days - 186) % 30)
    return digits(f"{jd} {J_MONTHS[jm - 1]} {jy}")


def style(size, color=INK, bold=False, align=TA_RIGHT, lead=1.75):
    return ParagraphStyle("s", fontName="Vazirmatn-Bold" if bold else "Vazirmatn", fontSize=size, leading=size * lead, textColor=color, alignment=align)


def para(text, st, width=WIDTH, prefix=""):
    return Paragraph(prefix + fa_wrapped(escape(str(text)), st.fontName, st.fontSize, width), st)


def clip(text, limit):
    """کوتاه‌کردن در پایان جمله، نه وسط آن."""
    text = " ".join(str(text or "").split())
    if len(text) <= limit:
        return text
    cut = text[:limit]
    return cut[: cut.rfind(". ") + 1] if ". " in cut else cut[: cut.rfind(" ")] + "…"


def heading(text):
    t = Table([[para(text, style(12.5, NAVY, True))]], colWidths=[WIDTH])
    t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 1.2, BLUE), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)]))
    return [Spacer(1, 9), t, Spacer(1, 5)]


def price_table(rows):
    widths = [WIDTH * x for x in (0.32, 0.22, 0.2, 0.1, 0.16)]
    head = ["منبع", "تغییر یک‌ماهه", "قیمت (دلار/تن)", "نوع", "کشور"]
    cells = [[para(h, style(8.5, white, True, TA_CENTER), 200) for h in head]]
    for r in rows:
        p = r["pct_change"]
        change = "—" if p is None else "بدون تغییر" if p == 0 else f"{num(abs(p), 1)}٪ {'افزایش' if p > 0 else 'کاهش'}"
        c = [r["source_name"] or "", change, num(r["value"]), r["price_type_fa"], COUNTRY.get(r["country"], r["country"])]
        tone = HexColor("#176C4C" if p > 0 else "#A52E4A") if p else INK  # افزایش سبز، کاهش قرمز (مثل سایت و مینی‌اپ)
        cells.append([para(x, style(8.5, tone if i == 1 else INK, i in (1, 2, 4), TA_CENTER), widths[i] - 8) for i, x in enumerate(c)])
    t = Table(cells, colWidths=widths, repeatRows=1)
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), NAVY), ("ROWBACKGROUNDS", (0, 1), (-1, -1), [white, SOFT]), ("LINEBELOW", (0, 1), (-1, -1), 0.4, LINE),
                           ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]))
    return t


def news_block(items, body_len):
    out = []
    for n in items:
        label, color = IMPACT.get(n.get("impact"), ("خنثی", "#52687D"))
        y, m, d = n["date"].split("-")
        src = "، ".join(s.get("name", "") for s in n.get("sources") or [] if s.get("name"))
        meta = f"{label} · {digits(int(d))} {G_MONTHS[int(m) - 1]}" + (f" · {src}" if src else "")
        out.append(KeepTogether([para(n["headline_fa"], style(10, INK, True)), para(meta, style(7.8, HexColor(color))), para(clip(n.get("analysis_fa"), body_len), style(8.8)), Spacer(1, 6)]))
    return out or [para("این هفته خبر تازه‌ای در این بخش ثبت نشد.", style(9, MUTED))]


def section(title, blocks):
    """عنوان همیشه با اولین بلوک در یک صفحه می‌ماند."""
    first = blocks[0]._content if isinstance(blocks[0], KeepTogether) else [blocks[0]]
    return [KeepTogether(heading(title) + first)] + blocks[1:]


def priority_table(rows):
    widths = [WIDTH * x for x in (0.5, 0.2, 0.3)]
    cells = [[para(h, style(8.5, white, True, TA_CENTER), 200) for h in ("واردات سالانه", "امتیاز از ۱۰۰", "کشور")]]
    for i, r in enumerate(rows, 1):
        note = (r.get("notes") or {}).get("market_size", "").split("؛")[0].split("(")[0].strip()
        cells.append([para(x, style(8.5, INK, j > 0, TA_CENTER), widths[j] - 8) for j, x in enumerate((digits(note).replace(",", "٬") or "—", num(r["score"], 1), f"{digits(i)}. {r['country']}"))])
    t = Table(cells, colWidths=widths)
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), NAVY), ("ROWBACKGROUNDS", (0, 1), (-1, -1), [white, SOFT]), ("LINEBELOW", (0, 1), (-1, -1), 0.4, LINE), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]))
    return t


def build(path, today):
    _register_fonts()
    usd, _ = build_price_tables(lookback_days=30)
    recent = (today - timedelta(days=60)).isoformat()
    bicarb = [r for r in usd if r["product"] == "sodium bicarbonate" and r["batch_date"] >= recent]
    news = sorted(recent_news(), key=lambda n: n.get("impact") in (None, "neutral"))  # اول فرصت و تهدید؛ داخل هر گروه تازه‌تر اول
    briefing = _load(os.path.join("brain", "briefing.json"), {})
    fresh = str(briefing.get("generated_at", ""))[:10] >= (today - timedelta(days=12)).isoformat()

    def frame(c, doc):
        c.saveState()
        w, h = A4
        top = 30 * mm if doc.page == 1 else 14 * mm
        c.setFillColor(NAVY)
        c.rect(0, h - top, w, top, fill=1, stroke=0)
        c.setFillColor(white)
        if doc.page == 1:
            c.setFont("Vazirmatn-Bold", 18)
            c.drawRightString(w - 15 * mm, h - 15 * mm, fa("خبرنامه‌ی هفتگی بازار جوش شیرین"))
            c.setFont("Vazirmatn", 10)
            c.drawRightString(w - 15 * mm, h - 23 * mm, fa(f"واحد تحقیق و توسعه‌ی سپهران شیمی · {jalali(today)}"))
        else:
            c.setFont("Vazirmatn-Bold", 9.5)
            c.drawRightString(w - 15 * mm, h - 9 * mm, fa(f"خبرنامه‌ی هفتگی بازار جوش شیرین · {jalali(today)}"))
        c.setFillColor(MUTED)
        c.setFont("Vazirmatn", 7.5)
        c.drawCentredString(w / 2, 8 * mm, fa(f"صفحه‌ی {digits(doc.page)} · منبع: داده‌های عمومی رصدشده در پلتفرم؛ قیمت FOB و CIF با هم مقایسه‌ی مستقیم نمی‌شوند"))
        c.restoreState()

    story = [Spacer(1, 15 * mm)]
    if fresh and briefing.get("headline"):
        box = Table([[para("توصیه‌ی هفته", style(8.5, BLUE, True), WIDTH - 24)], [para(briefing["headline"], style(10.5, NAVY, True), WIDTH - 24)]], colWidths=[WIDTH])
        box.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), SOFT), ("BOX", (0, 0), (-1, -1), 0.6, LINE), ("LEFTPADDING", (0, 0), (-1, -1), 12), ("RIGHTPADDING", (0, 0), (-1, -1), 12), ("TOPPADDING", (0, 0), (-1, 0), 6), ("BOTTOMPADDING", (0, 1), (-1, 1), 9)]))
        story.append(box)
    if bicarb:
        story += section("قیمت جهانی جوش شیرین", [price_table(bicarb)])
    story += section("خبرهای مهم بازار", news_block([n for n in news if n.get("topic") != TRANSIT_TOPIC][:5], 330))
    story += section("ترانزیت و حمل‌ونقل", news_block([n for n in news if n.get("topic") == TRANSIT_TOPIC][:3], 280))
    top = _load(os.path.join("brain", "country_scores.json"), {}).get("countries", [])[:8]
    if top:
        story += section("اولویت‌های صادرات", [priority_table(top)])
    doc = SimpleDocTemplate(path, pagesize=A4, topMargin=18 * mm, bottomMargin=14 * mm, leftMargin=15 * mm, rightMargin=15 * mm, title="خبرنامه‌ی هفتگی بازار جوش شیرین", author="سپهران شیمی")
    doc.build(story, onFirstPage=frame, onLaterPages=frame)
    return doc.page


def main():
    today = (datetime.now(timezone.utc) + timedelta(hours=3, minutes=30)).date()  # تهران
    meta_file = os.path.join(OUT, "weekly.json")
    if "--force" not in sys.argv:
        if today.weekday() not in (4, 5):
            return print("[SKIP] خبرنامه فقط جمعه و شنبه ساخته می‌شود.")
        try:
            with open(meta_file, encoding="utf-8") as f:
                if json.load(f).get("date") == today.isoformat():
                    return print("[SKIP] خبرنامه‌ی امروز ساخته شده است.")
        except (OSError, ValueError):
            pass
    os.makedirs(OUT, exist_ok=True)
    pages = build(os.path.join(OUT, "weekly.pdf"), today)
    with open(meta_file, "w", encoding="utf-8") as f:
        json.dump({"date": today.isoformat(), "pages": pages}, f)
    print(f"[OK] خبرنامه‌ی {jalali(today)}: {pages} صفحه")


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    main()
