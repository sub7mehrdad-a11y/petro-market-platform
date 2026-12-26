"""
ورود گزارش‌های Word/PDF پوشه‌ی «گزارش/» به مخزن گزارش‌های سایت.

دو نوع گزارش داریم (طبق تصمیم مدیریتی پروژه):
  - "detailed" (گزارش مفصل، مثل گزارش برزیل): متن کامل و طولانیه. فقط با
    فرمت/جدول‌بندی مرتب بایگانی می‌شه — بدون دخالت هوش مصنوعی در محتوا، چون
    محتوا باید عیناً همون چیزی بمونه که نویسنده نوشته.
  - "summary" (گزارش مدیریتی/خلاصه، مثل گزارش کنیا): همونیه که به مدیران داده
    می‌شه. با Gemini پردازش می‌شه تا آمار کلیدی و نمودارها ازش استخراج بشه —
    ولی متن هر بخش عیناً از سند اصلی نگه داشته می‌شه (خلاصه/بازنویسی نمی‌شه؛
    قانون «کپی نکن» فقط برای اخبار/محتوای شخص ثالثه، این گزارش خودمونه).

برای اضافه‌کردن گزارش جدید: یک ورودی به REPORTS اضافه کن.

خروجی:
  - reports/parsed/<id>.json   (نسخه‌ی ساختاریافته برای رندر هوشمند وب‌سایت)
  - reports/<کشور>/<فایل اصلی>  (فایل اصلی، برای دانلود)
  - reports/manifest.json به‌روزرسانی می‌شه
"""

import os
import re
import sys
import json
import shutil
from datetime import datetime, timezone

import httpx
import pdfplumber
from google import genai

sys.path.insert(0, os.path.dirname(__file__))
from docx_blocks import extract_blocks, extract_plain_text
from report_theme import reskin_html

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

BASE_DIR = os.path.dirname(os.path.dirname(__file__))
SRC_DIR = os.path.join(BASE_DIR, "گزارش")
REPORTS_DIR = os.path.join(BASE_DIR, "reports")
PARSED_DIR = os.path.join(REPORTS_DIR, "parsed")
MANIFEST_FILE = os.path.join(REPORTS_DIR, "manifest.json")
# داخل web/public چون Next.js هرچی اونجا باشه رو مستقیم و بدون هیچ API اضافه
# از ریشه‌ی سایت سرو می‌کنه — همون کاری که برای عکس‌های داخل گزارش‌ها لازمه.
IMAGES_OUT_DIR = os.path.join(BASE_DIR, "web", "public", "report-images")
# گزارش‌های مفصلی که خودشون یک فایل HTML مستقل (خودبسنده، با CSS/JS خودشون)
# هستن -- عیناً همین‌جا کپی می‌شن تا توی صفحه‌ی گزارش داخل یک iframe لود بشن
# (نه پارس‌شدن به بلوک مثل docx، چون طراحی/چارت‌های خودش رو داره و پارس‌کردن
# نابودش می‌کنه).
HTML_OUT_DIR = os.path.join(BASE_DIR, "web", "public", "report-html")
HTML_TITLE_RE = re.compile(r"<title>(.*?)</title>", re.IGNORECASE | re.DOTALL)

CONTENT_TYPE_EXT = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/gif": "gif",
    "image/bmp": "bmp",
    "image/webp": "webp",
}

# برای پیدا کردن لینک‌هایی که مستقیم به یک فایل عکس اشاره می‌کنن (نه صفحه‌ی
# محصول) — مثل لینک‌های «دانلود عکس محصول» توی گزارش‌های خرده‌فروشی.
IMAGE_URL_RE = re.compile(r"\.(jpe?g|png|webp|gif|bmp)(?:[?#]|$)", re.IGNORECASE)
DOWNLOAD_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"
    )
}

GEMINI_MODEL = "gemini-3.6-flash"

REPORTS = [
    {
        # بازنویسی‌شده به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "گزارش_مدیریتی_بازار_برزیل_بروزرسانی_۲۰۲۵.html",
        "country": "برزیل",
        "type": "detailed",
    },
    {
        # بازنویسی‌شده به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "گزارش استراتژِی بازایابی عراق.html",
        "country": "عراق",
        "type": "detailed",
    },
    {
        # بازار خرده‌فروشی و قیمت‌های واقعی جوش شیرین در سوپرمارکت‌ها و
        # فروشگاه‌های آنلاین عراق — شامل لینک به صفحه‌ی محصول و عکس هر برند.
        # بازنویسی‌شده به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "گزارش_جامع_بازار_خرده_فروشی_و_جوش_شیرین_در_عراق.html",
        "country": "عراق",
        "type": "detailed",
    },
    {
        "file": "گزارش مدیریتی اردن.docx",
        "country": "اردن",
        "type": "summary",
    },
    {
        "file": "گزارش تحلیلی بازار واردات جوش شیرین کنیا (HS 283630).docx.pdf",
        "country": "کنیا",
        "type": "summary",
    },
    {
        "file": "گزارش_خلاصه_بازار_جوش_شیرین_برزیل.docx",
        "country": "برزیل",
        "type": "summary",
    },
    {
        "file": "turkey-baking-soda-market-v2.docx",
        "country": "ترکیه",
        "type": "summary",
    },
    {
        # بازنویسی‌شده به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "گزراش کامل ترکیه جمینای.html",
        "country": "ترکیه",
        "type": "detailed",
    },
    {
        "file": "گزارش تحقیق بازار سوریه.docx",
        "country": "سوریه",
        "type": "summary",
    },
    {
        "file": "گزارش_خلاصه_بازار_جوش_شیرین_ارمنستان.docx",
        "country": "ارمنستان",
        "type": "summary",
    },
    {
        # بازنویسی‌شده به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "گزارش_تحلیلی_بازار_جوش_شیرین_ارمنستان.html",
        "country": "ارمنستان",
        "type": "detailed",
    },
    {
        "file": "گزارش_خلاصه_بازار_جوش_شیرین_روسیه.docx",
        "country": "روسیه",
        "type": "summary",
    },
    {
        # بازنویسی‌شده به HTML طراحی‌شده (طبق خواسته‌ی کاربر) — نسخه‌ی Word قبلی
        # جایگزین شد. محتوا عیناً از نسخه‌ی Word اصلی است (بدون کم/زیاد کردن
        # عدد)، فقط با نمودار Chart.js و جدول‌بندی/کارت‌های طراحی‌شده‌ی سایت.
        "file": "گزارش_تحلیلی_بازار_جوش_شیرین_روسیه.html",
        "country": "روسیه",
        "type": "detailed",
    },
    {
        "file": "گزارش_خلاصه_بازار_جوش_شیرین_ازبکستان.docx",
        "country": "ازبکستان",
        "type": "summary",
    },
    {
        # بازنویسی‌شده به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "گزارش_تحلیلی_بازار_جوش_شیرین_ازبکستان.html",
        "country": "ازبکستان",
        "type": "detailed",
    },
    {
        # پروفایل رقابتی چین -- جدا از گزارش‌های «بازار X» (که بازارهای واردکننده‌ن)،
        # این‌ها پژوهش رقیب/صادرکننده‌ن، دقیقاً مثل گزارش‌های ترکیه که از قبل
        # این‌جا هستن. چین هم مثل ترکیه/روسیه هم‌زمان «کشور» (صفحه‌ی /countries)
        # و «رقیب» (صفحه‌ی /competitors) است.
        # بازنویسی‌شده به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "تحلیل رقیب جوش شیرین چین.html",
        "country": "چین",
        "type": "detailed",
    },
    {
        # بازنویسی‌شده به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "China_Baking_Soda_Competitor_Research_v2.html",
        "country": "چین",
        "type": "detailed",
    },
    {
        # بازنویسی‌شده به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "منابع تجاری جوش شیرین چین.html",
        "country": "چین",
        "type": "detailed",
    },
    {
        # PDF است -- نوع «detailed» از PDF پشتیبانی نمی‌کنه، پس «summary»
        # (با استخراج Gemini) استفاده می‌شه.
        "file": "China_sodium_bicarbonate_executive_report.pdf",
        "country": "چین",
        "type": "summary",
    },
    {
        # پروفایل رقابتی روسیه -- جدا از گزارش‌های «بازار روسیه» (که از دید
        # واردکننده‌ی جوش شیرین به روسیه‌ست)؛ این یکی روسیه رو به‌عنوان
        # صادرکننده/رقیب بررسی می‌کنه (منبع اصلی رکورد روسیه در competitors.json).
        # بازنویسی‌شده به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "پروفایل_رقابتی_روسیه_جوش_شیرین.html",
        "country": "روسیه",
        "type": "detailed",
    },
    {
        # گزارش پس‌زمینه‌ی جهانی (نه یک کشور خاص) — منابع باز اینترنتی برای
        # رصد قیمت سودا اش/جوش شیرین و شاخص‌های ترانزیت. country="جهانی"
        # عمداً از getCountries()/enrich_countries.py مستثنا شده چون یک
        # کشور واقعی نیست.
        # بازنویسی‌شده به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "گزارش پس‌زمینه بازار جهانی سودا اش.html",
        "country": "جهانی",
        "type": "detailed",
    },
    {
        # گزارش مصرف سرانه‌ی جهانی — منبع جدول مصرف سرانه‌ای که در
        # data/per_capita_consumption.json (ساخته‌شده‌ی دستی از جدول این
        # گزارش) روی صفحه‌ی هر کشور استفاده می‌شه. country="جهانی" چون
        # گزارش پس‌زمینه است، نه مخصوص یک کشور.
        # بازنویسی‌شده به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "مصرف جهانی جوش شیرین.html",
        "country": "جهانی",
        "type": "detailed",
    },
    {
        "file": "گزارش_خلاصه_بازار_جوش_شیرین_قزاقستان.docx",
        "country": "قزاقستان",
        "type": "summary",
    },
    {
        # از این گزارش به بعد قالب گزارش‌های مفصل HTML شد (خواناتر/جذاب‌تر از Word
        # ساده) — نسخه‌ی Word قبلی این گزارش با این فایل جایگزین شد (طبق خواسته‌ی
        # کاربر). به‌جای پارس‌شدن به بلوک (مثل docx)، عیناً به شکل صفحه‌ی HTML
        # مستقل داخل iframe نمایش داده می‌شه — نگاه کن build_html_report().
        "file": "گزارش_تحلیلی_بازار_جوش_شیرین_قزاقستان.html",
        "country": "قزاقستان",
        "type": "detailed",
    },
    {
        # گزارش خرده‌فروشی/توزیع داخلی — جدا از گزارش تحلیلی بالا (که سمت
        # واردات/تجارت کلان قزاقستانه)؛ این یکی زنجیره‌ی توزیع، برندها، و
        # لایه‌های قیمتی از گمرک تا قفسه‌ی مصرف‌کننده رو پوشش می‌ده. بازنویسی‌شده
        # به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "گزارش_خرده‌فروشی_بازار_جوش_شیرین_قزاقستان.html",
        "country": "قزاقستان",
        "type": "detailed",
    },
    {
        # پروفایل عمیق تولیدکننده‌ی مسلط داخلی روسیه — جدا از گزارش‌های «بازار
        # روسیه» بالاتر (که سمت واردات/رقابت رو پوشش می‌دن)، این یکی تک‌شرکتیه؛
        # همین داده برای غنی‌سازی producers[0] در data/competitors.json هم
        # استفاده شد (ساختار مالکیت، هزینه، مشتریان، قیمت صادراتی).
        # بازنویسی‌شده به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "تحلیل_شرکت_سودای_باشقیرستان.html",
        "country": "روسیه",
        "type": "detailed",
    },
    {
        # گزارش راهبردی ترانزیت/کریدورهای حمل‌ونقل اوراسیا (بر پایه‌ی گزارش
        # EDB «شبکه‌ی حمل‌ونقل اوراسیا» + رصد رویدادهای ژئوپلیتیک ۲۰۲۵-۲۰۲۶) —
        # به خودِ اتحادیه‌ی اوراسیا (EAEU) مربوطه، نه یک کشور خاص؛ country="اوراسیا"
        # مثل "جهانی" یک برچسب غیر-کشوریه (نگاه کن NON_COUNTRY_LABELS و
        # UNION_REPORT_LABELS توی web/lib/data.js) و توی صفحه‌ی /unions/eaeu
        # نمایش داده می‌شه، نه توی /countries.
        # بازنویسی‌شده به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "گزارش_ترانزیت_اوراسیا.html",
        "country": "اوراسیا",
        "type": "detailed",
    },
    {
        # رژیم تجاری CIS (مشترک‌المنافع کشورهای مستقل) و جایگاه جوش شیرین در
        # اون — به خودِ اتحادیه‌ی CIS مربوطه، نه یک کشور خاص؛ country="سی‌آی‌اس"
        # مثل "اوراسیا" یک برچسب غیر-کشوریه (نگاه کن NON_COUNTRY_LABELS و
        # UNION_REPORT_LABELS توی web/lib/data.js) و توی صفحه‌ی /unions/cis
        # نمایش داده می‌شه، نه توی /countries. کاربر خودش نویسنده‌ی HTML بود
        # (مثل گزارش قزاقستان)، فقط جای‌گذاری و اتصال به پایپ‌لاین لازم بود.
        "file": "گزارش_رژیم_تجاری_CIS_و_جوش_شیرین.html",
        "country": "سی‌آی‌اس",
        "type": "detailed",
    },
    {
        # ساختار تجاری شورای همکاری خلیج فارس (GCC) و اثر آن بر تجارت جوش شیرین — به خودِ اتحادیه
        # مربوطه، نه یک کشور خاص؛ country="شورای همکاری خلیج فارس" برچسب غیر-کشوریه (مثل "سی‌آی‌اس")
        # و توی /unions/gcc نمایش داده می‌شه، نه توی /countries (نگاه کن UNION_REPORT_LABELS).
        "file": "گزارش_شورای_همکاری_خلیج_فارس_و_جوش_شیرین.html",
        "country": "شورای همکاری خلیج فارس",
        "type": "detailed",
    },
    {
        # بازنویسی‌شده به HTML طراحی‌شده — نسخه‌ی Word قبلی جایگزین شد.
        "file": "گزارش_تحلیلی_بازار_جوش_شیرین_تاجیکستان.html",
        "country": "تاجیکستان",
        "type": "detailed",
    },
    {
        # طبق درخواست صریح کاربر، این خلاصه هم (برخلاف قاعده‌ی معمول «فقط
        # گزارش‌های مفصل به HTML تبدیل می‌شن») به همون سیستم طراحی/Chart.js
        # بازنویسی شد؛ type از "summary" به "detailed" عوض شد تا از مسیر
        # کپی بایت‌به‌بایت HTML رد بشه، نه پردازش Gemini.
        "file": "گزارش_خلاصه_بازار_جوش_شیرین_تاجیکستان.html",
        "country": "تاجیکستان",
        "type": "detailed",
    },
    {
        # گزارش تحلیلی ویرایش‌شده‌ی خود کاربر (docx) — عیناً به HTML با همان سیستم
        # طراحی/Chart.js گزارش‌های دیگه تبدیل شد (متن بدون تغییر؛ فقط قالب و نمودار).
        "file": "گزارش_تحلیلی_بازار_جوش_شیرین_قرقیزستان.html",
        "country": "قرقیزستان",
        "type": "detailed",
    },
    {
        # گزارش خلاصه‌ی مدیریتی (docx خود کاربر) — مثل بقیه‌ی خلاصه‌ها با Gemini ساختاردهی می‌شه
        # (آمار کلیدی/نمودار؛ متن عیناً) و توی «گزارش‌های هوشمند» نمایش داده می‌شه.
        "file": "گزارش_خلاصه_بازار_جوش_شیرین_قرقیزستان.docx",
        "country": "قرقیزستان",
        "type": "summary",
    },
    {
        # گزارش مصرف گرید همودیالیز (ایران و جهان) — برای هیئت‌مدیره؛ HTML با جدول/نمودار
        # و ارجاع‌های شماره‌دار. country="جهانی" چون نه مخصوص یک بازار هدفه (برچسب
        # غیر-کشوری، مثل «مصرف جهانی جوش شیرین»).
        "file": "گزارش_مصرف_جوش_شیرین_دیالیز.html",
        "country": "جهانی",
        "type": "detailed",
    },
    {
        # بازار بی‌کربنات سدیم گرید دارویی و دیالیز در ایران و شش بازار منطقه‌ای (docx ویرایش‌شده‌ی خود کاربر، نوامبر ۲۰۲۶)
        # → HTML با قالب گزارش‌های پلتفرم (جدول‌ها و شکل‌ها عیناً). country="جهانی": برچسب غیر-کشوری مثل گزارش دیالیز قبلی.
        "file": "گزارش_بیکربنات_دارویی_و_دیالیز_ایران_و_منطقه.html",
        "country": "جهانی",
        "type": "detailed",
        "docx": "گزارش_بیکربنات_دارویی_و_دیالیز_ایران_و_منطقه.docx",
    },
    {
        # گزارش جامع تحلیلی بازار واردات هند (docx خود کاربر، ۱۴ اکتبر ۲۰۲۶) → HTML با چارت و جدول؛ متن عیناً.
        "file": "گزارش_تحلیلی_بازار_جوش_شیرین_هند.html",
        "country": "هند",
        "type": "detailed",
    },
    {
        # گزارش خلاصه‌ی مدیریتی بازار واردات هند (docx خود کاربر، نسخه‌ی `_1`، ۱۸ اکتبر ۲۰۲۶) —
        # مثل بقیه‌ی خلاصه‌ها با Gemini ساختاردهی می‌شه (آمار کلیدی/نمودار؛ متن عیناً) و توی «گزارش‌های هوشمند» می‌آد.
        # نسخه‌ی HTML (چارت و جدول) در پوشه‌ی تحلیل بازار هند کاربر ذخیره شد.
        "file": "گزارش_خلاصه_بازار_جوش_شیرین_هند.docx",
        "country": "هند",
        "type": "summary",
    },
    {
        # پروفایل رقابتی هند (docx خود کاربر، ۱۷ اکتبر ۲۰۲۶) → HTML با چارت و جدول؛ متن عیناً.
        # صفحه‌ی رقیب هند (/competitors/india) هم از همین پروفایل ساخته شده.
        "file": "پروفایل_رقابتی_هند_جوش_شیرین.html",
        "country": "هند",
        "type": "detailed",
        # نسخه‌ی Word اصلی کنار HTML برای دانلود (فیلد docx_* در manifest)
        "docx": "پروفایل_رقابتی_هند_جوش_شیرین_کامل.docx",
    },
    {
        # محصول جدید، خارج از سبد جوش شیرین — بررسی بازار داخلی ایران برای
        # سیال انتقال حرارت سنتزی «ترموتک». به همین دلیل override صریح
        # "product" دارد (نگاه کن تابع entry_product پایین‌تر)؛ country هم
        # "ایران" است چون این گزارش درباره‌ی بازار مصرف داخلی‌ست، نه یک کشور
        # هدف صادراتی مثل بقیه‌ی REPORTS.
        "file": "گزارش_بازار_روغن_حرارتی_ترموتک.html",
        "country": "ایران",
        "type": "detailed",
        "product": "روغن حرارتی سنتزی",
    },
    {
        # بازار و اقتصاد تولید جوش‌شیرین بسته‌بندی ۵۰۰ گرمی (docx خود کاربر، مهر ۱۴۰۵) → HTML با چارت و جدول؛ متن عیناً.
        # چند کشور (ایران/ترکیه/روسیه + بازارهای هدف) را پوشش می‌دهد، پس country="جهانی" (برچسب غیر-کشوری).
        # نسخه‌ی Word اصلی کنار HTML برای دانلود.
        "file": "گزارش_بازار_و_هزینه_جوش_شیرین_۵۰۰_گرمی.html",
        "country": "جهانی",
        "type": "detailed",
        "docx": "گزارش_بازار_و_هزینه_جوش_شیرین_۵۰۰_گرمی.docx",
    },
    {
        # گزارش جامع تحلیلی بازار واردات عربستان سعودی (docx ویرایش‌شده‌ی کاربر `_1`، مهر ۱۴۰۵) → HTML با چارت و جدول؛ متن عیناً
        # (شماره‌ی بخش‌ها پشت‌سرهم شد: ۱۰ → ۹) + نقشه‌ی تعاملی مسیرها (خودبسنده) به‌جای تصویر نقشه‌ی ۱. نسخه‌ی Word برای دانلود.
        "file": "گزارش_تحلیلی_بازار_جوش_شیرین_عربستان.html",
        "country": "عربستان سعودی",
        "type": "detailed",
        "docx": "گزارش_تحلیلی_بازار_جوش_شیرین_عربستان_کامل.docx",
    },
    {
        # گزارش خلاصه‌ی مدیریتی عربستان سعودی (docx `_1`) — مثل بقیه‌ی خلاصه‌ها با Gemini ساختاردهی می‌شه و در «گزارش‌های هوشمند» می‌آد.
        "file": "گزارش_خلاصه_بازار_جوش_شیرین_عربستان.docx",
        "country": "عربستان سعودی",
        "type": "summary",
    },
    {
        # گزارش جامع تحلیلی بازار واردات امارات (docx ویرایش‌شده‌ی کاربر `_1`، آبان ۱۴۰۵) → HTML با چارت و جدول؛ متن عیناً
        # (شماره‌ی بخش‌ها پشت‌سرهم شد: بخش‌های ۲ و ۶ و ۱۲ در فایل کاربر حذف شده بود) + نقشه‌ی تعاملی (خودبسنده) به‌جای دو
        # اسکرین‌شات نقشه. نسخه‌ی Word اصلی کنار HTML برای دانلود.
        "file": "گزارش_تحلیلی_بازار_جوش_شیرین_امارات.html",
        "country": "امارات",
        "type": "detailed",
        "docx": "گزارش_تحلیلی_بازار_جوش_شیرین_امارات_کامل.docx",
    },
    {
        # گزارش خلاصه‌ی مدیریتی امارات (docx `_1`) — مثل بقیه‌ی خلاصه‌ها با Gemini ساختاردهی می‌شه و در «گزارش‌های هوشمند» می‌آید.
        "file": "گزارش_خلاصه_بازار_جوش_شیرین_امارات.docx",
        "country": "امارات",
        "type": "summary",
    },
    {
        # گزارش جامع تحلیلی بازار واردات کویت (docx کاربر، آبان ۱۴۰۵) → HTML با چارت و جدول؛ متن عیناً (زیرعنوان‌ها شماره گرفتند و «منابع»
        # شماره‌ی ۱۴) + نقشه‌ی تعاملی کاربر (خودبسنده) در پایان بخش ۸. ساخت: scripts/build_kuwait_report_html.py. نسخه‌ی Word اصلی برای دانلود.
        "file": "گزارش_تحلیلی_بازار_جوش_شیرین_کویت.html",
        "country": "کویت",
        "type": "detailed",
        "docx": "گزارش_تحلیلی_بازار_جوش_شیرین_کویت_کامل.docx",
    },
    {
        # گزارش خلاصه‌ی مدیریتی کویت (docx) — مثل بقیه‌ی خلاصه‌ها با Gemini ساختاردهی می‌شه و در «گزارش‌های هوشمند» می‌آید.
        "file": "گزارش_خلاصه_بازار_جوش_شیرین_کویت.docx",
        "country": "کویت",
        "type": "summary",
    },
    {
        # گزارش جامع تحلیلی بازار واردات تانزانیا (docx `_1` ویرایش‌شده‌ی خود کاربر، آذر ۱۴۰۵) → HTML با ۶ نمودار و ۱۲ جدول از جدول‌های
        # خود گزارش؛ متن عیناً («منابع» بخش ۱۱ شد، برچسب‌های یافته/فرصت/ریسک کارت شدند) + نقشه‌ی تعاملی خودبسنده به‌جای تصویر نمونه‌ی
        # بخش ۹. ساخت: scripts/build_tanzania_report_html.py. نسخه‌ی Word اصلی برای دانلود.
        "file": "گزارش_تحلیلی_بازار_جوش_شیرین_تانزانیا.html",
        "country": "تانزانیا",
        "type": "detailed",
        "docx": "گزارش_تحلیلی_بازار_جوش_شیرین_تانزانیا_کامل.docx",
    },
    {
        # گزارش خلاصه‌ی مدیریتی تانزانیا (docx `_1`) — مثل بقیه‌ی خلاصه‌ها با Gemini ساختاردهی می‌شه و در «گزارش‌های هوشمند» می‌آید.
        "file": "گزارش_خلاصه_بازار_جوش_شیرین_تانزانیا.docx",
        "country": "تانزانیا",
        "type": "summary",
    },
    {
        # گزارش بازار جوش شیرین افغانستان ۱۴۰۴ (docx خود کاربر، ۲۸ آذر ۱۴۰۵) → HTML؛ متن عیناً از docx. ⚠ docx شامل فروش/خریدار/قیمت فروش و
        # بهای تمام‌شده‌ی شرکت است و مخزن عمومی است: این‌جا فقط «نسخه‌ی سطح بازار» می‌آید (بخش‌های تحلیل فروش و پاکت ۵۰۰ گرمی حذف) —
        # نسخه‌ی کامل فقط در «آرشیو گزارش‌های محرمانه» روی سرور. بنابراین docx برای دانلود ندارد. ساخت: scripts/build_afghanistan_report_html.py.
        "file": "گزارش_تحلیلی_بازار_جوش_شیرین_افغانستان.html",
        "country": "افغانستان",
        "type": "detailed",
    },
    {
        # گزارش تحلیلی بازار پاکستان (HTML/Word خود کاربر، دی ۱۴۰۵) → همان متن و نمودارها با قالب پلتفرم؛ ساخت: scripts/build_pakistan_report_html.py.
        # صفحه‌ی رقیب پاکستان (/competitors/pakistan) هم از بخش ۴ همین گزارش ساخته شده.
        "file": "گزارش_تحلیلی_بازار_جوش_شیرین_پاکستان.html",
        "country": "پاکستان",
        "type": "detailed",
        "docx": "گزارش_تحلیلی_بازار_جوش_شیرین_پاکستان_کامل.docx",
    },
    {
        # پژوهش بازار و فناوری «بکینگ پودر» (docx خود کاربر، ۱۶ آبان ۱۴۰۵) → HTML با چارت و جدول؛ متن عیناً
        # (شماره‌ی بخش‌ها پشت‌سرهم شد و عنوان تنهای «۸» حذف شد). محصولش بکینگ پودر است (نه جوش‌شیرین) و چند کشور را پوشش
        # می‌دهد، پس country="جهانی". نسخه‌ی Word اصلی کنار HTML برای دانلود.
        "file": "گزارش_پژوهش_بازار_و_فناوری_بکینگ_پودر.html",
        "country": "جهانی",
        "type": "detailed",
        "product": "بکینگ پودر",
        "docx": "گزارش_پژوهش_بازار_و_فناوری_بکینگ_پودر.docx",
    },
    {
        # گزارش امکان‌سنجی واردات فولاد ضدزنگ ۳۰۴ و ۳۱۶ از چین به ایران (docx خود کاربر، آذر ۱۴۰۵) → HTML با قالب پلتفرم؛
        # متن عیناً؛ شماره‌ی زیربخش‌ها پشت‌سرهم شد (کاربر یک بخش را حذف کرده بود). محصول جوش‌شیرین نیست و کشور خاصی هم ندارد
        # ⇒ country="جهانی"، product جدا. نسخه‌ی Word (با شماره‌گذاری اصلاح‌شده) برای دانلود.
        "file": "گزارش_امکان‌سنجی_واردات_فولاد_ضدزنگ_از_چین.html",
        "country": "جهانی",
        "type": "detailed",
        "product": "فولاد ضدزنگ (استیل)",
        "docx": "گزارش_امکان‌سنجی_واردات_فولاد_ضدزنگ_از_چین.docx",
    },
]

PRODUCT = "جوش شیرین"


def entry_product(entry: dict) -> str:
    """محصول این ورودی — پیش‌فرض PRODUCT (جوش شیرین)، مگر اینکه خودِ ورودی
    صریحاً "product" جدا داشته باشه (مثل گزارش ترموتک، محصول دیگری)."""
    return entry.get("product", PRODUCT)

SUMMARY_EXTRACTION_SYSTEM_PROMPT = """
تو یک دستیار ساختاردهی گزارش هستی. من متن کامل یک گزارش مدیریتی (خودِ متعلق به
شرکت ما، نه محتوای شخص ثالث) رو می‌دم. باید همین متن رو به یک ساختار JSON
تبدیل کنی — **بدون خلاصه‌سازی، بازنویسی یا حذف محتوا**. متن هر بخش باید عیناً
از سند اصلی باشه (فقط می‌تونی ایموجی‌های نموداری مثل 🟩🟦 رو حذف کنی چون به‌جاش
نمودار واقعی می‌سازیم).

ساختار خروجی (فقط همین JSON، بدون markdown fence، بدون توضیح اضافه):
{
  "title": "عنوان گزارش (از خط اول سند)",
  "key_stats": [
    {"label": "مثلاً حجم واردات", "value": "۱۰,۷۲۵", "unit": "تن"}
  ],
  "sections": [
    {"heading": "عنوان بخش (اگر توی سند مشخص بود)", "body": "متن کامل و بدون تغییر همون بخش"}
  ],
  "charts": [
    {
      "type": "bar",
      "title": "عنوان نمودار",
      "unit": "دلار/تن",
      "categories": ["برچسب۱", "برچسب۲"],
      "series": [{"name": "نام سری", "values": [عدد۱, عدد۲]}]
    }
  ]
}

قوانین:
- هر عددی که توی متن به‌صورت مقایسه‌ای اومده (چند مورد با همون واحد، مثل مقایسه‌ی
  قیمت چند تأمین‌کننده یا روند چند سال) رو به یک chart تبدیل کن.
- key_stats فقط برای آمار تکی مهم (نه مقایسه‌ای) استفاده کن.
- هیچ عددی رو از خودت اختراع نکن؛ فقط چیزی که توی متن هست.
"""


def extract_json_object(text: str) -> dict:
    fence_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    raw = fence_match.group(1) if fence_match else text
    obj_match = re.search(r"\{.*\}", raw, re.DOTALL)
    if not obj_match:
        raise ValueError("پاسخ مدل شامل JSON object نبود:\n" + text[:500])
    return json.loads(obj_match.group(0))


def extract_pdf_text(path: str) -> str:
    lines = []
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            text = page.extract_text() or ""
            lines.append(text)
    return "\n".join(lines)


def slugify_id(filename: str, prefix: str) -> str:
    stem = os.path.splitext(os.path.splitext(filename)[0])[0]  # handles .docx.pdf هم
    stem = re.sub(r"[^\w؀-ۿ]+", "-", stem).strip("-")
    return f"{prefix}-{stem}"[:80]


def _save_embedded_images(blocks: list[dict], report_id: str, out_dir: str) -> None:
    """
    بلوک‌های نوع «image» که extract_blocks بایت خامشون رو برگردونده (عکس‌های
    اینلاین واقعی داخل خودِ فایل Word) رو به فایل واقعی ذخیره می‌کنه و بلوک رو
    به {"type": "image", "src": "/report-images/..."} تبدیل می‌کنه — چون بایت
    خام قابل json.dump نیست. فقط بلوک‌هایی که هنوز "bytes" خام دارن دست می‌خوره
    (بلوک‌های عکسِ از‌قبل‌دانلودشده توسط _download_linked_images رو نادیده
    می‌گیره، چون اون‌ها از قبل به شکل نهایی src رسیدن).
    """
    counter = 0
    for b in blocks:
        if b.get("type") != "image" or "bytes" not in b:
            continue
        counter += 1
        ext = CONTENT_TYPE_EXT.get(b["content_type"], "png")
        filename = f"img-{counter}.{ext}"
        os.makedirs(out_dir, exist_ok=True)
        with open(os.path.join(out_dir, filename), "wb") as f:
            f.write(b["bytes"])
        b.clear()
        b["type"] = "image"
        b["src"] = f"/report-images/{report_id}/{filename}"


def _download_linked_images(blocks: list[dict], report_id: str, out_dir: str) -> list[dict]:
    """
    وقتی یک پاراگراف (توی runs، طبق docx_blocks._paragraph_runs) لینک مستقیم
    به یک فایل عکس داره (مثل لینک «دانلود عکس محصول» در گزارش‌های خرده‌فروشی)،
    عکس رو واقعاً دانلود و بلافاصله بعد از همون پاراگراف یک بلوک «image» جدید
    تزریق می‌کنه — دقیقاً همون خواسته‌ی «عکس رو دانلود کن و توی متن بذار».

    اگه دانلود شکست بخوره (سایت مسدود کنه، لینک از کار افتاده باشه، محتوا عکس
    نباشه...)، هیچ اتفاقی نمی‌افته و فقط لاگ می‌شه — همون لینک متنیِ کاربردی
    (توی runs، از قبل تنظیم‌شده) دست‌نخورده می‌مونه، که دقیقاً fallback
    خواسته‌شده‌ست: «اگه نشد، همون لینک رو توی متن بذار».
    """
    result = []
    counter = 0
    with httpx.Client(follow_redirects=True, timeout=20.0, headers=DOWNLOAD_HEADERS) as client:
        for block in blocks:
            result.append(block)
            for run in block.get("runs", []):
                href = run.get("href")
                if not href or not IMAGE_URL_RE.search(href):
                    continue
                try:
                    resp = client.get(href)
                    resp.raise_for_status()
                    content_type = resp.headers.get("content-type", "").split(";")[0].strip().lower()
                    ext = CONTENT_TYPE_EXT.get(content_type)
                    if not ext:
                        print(f"  [WARN] content-type ناشناخته ({content_type}) برای {href} — رد شد.")
                        continue
                    counter += 1
                    os.makedirs(out_dir, exist_ok=True)
                    filename = f"web-img-{counter}.{ext}"
                    with open(os.path.join(out_dir, filename), "wb") as f:
                        f.write(resp.content)
                    result.append({"type": "image", "src": f"/report-images/{report_id}/{filename}"})
                except Exception as e:
                    print(f"  [WARN] دانلود عکس ناموفق ({href}): {e}")
    return result


def build_detailed_report(path: str, report_id: str) -> dict:
    blocks = extract_blocks(path)
    title = None
    if blocks and blocks[0]["type"] == "heading":
        title = blocks.pop(0)["text"]
    elif blocks and blocks[0]["type"] == "paragraph" and len(blocks[0]["text"]) <= 160:
        # بعضی اسناد با یک پاراگراف عنوان‌گونه شروع می‌شن نه heading واقعی؛
        # اگه کوتاه بود همون رو عنوان بگیر تا اسم فایل به‌عنوان عنوان نیفته.
        title = blocks.pop(0)["text"]

    out_dir = os.path.join(IMAGES_OUT_DIR, report_id)
    if os.path.exists(out_dir):
        shutil.rmtree(out_dir)  # اجرای دوباره = بازسازی کامل، بدون فایل یتیم

    blocks = _download_linked_images(blocks, report_id, out_dir)
    _save_embedded_images(blocks, report_id, out_dir)

    return {"title": title, "blocks": blocks}


def build_html_report(path: str, report_id: str) -> dict:
    # کپی بایت‌به‌بایت (نه متنی) تا هیچ تبدیل line-ending/encoding‌ای رخ نده —
    # فایل دقیقاً همون چیزیه که سرو می‌شه. عنوان جدا از روی همون بایت‌ها
    # (decode برای رجکس) استخراج می‌شه، بدون بازنویسی فایل.
    with open(path, "rb") as f:
        raw = f.read()

    title_match = HTML_TITLE_RE.search(raw.decode("utf-8"))
    title = title_match.group(1).strip() if title_match else None

    os.makedirs(HTML_OUT_DIR, exist_ok=True)
    dest = os.path.join(HTML_OUT_DIR, f"{report_id}.html")
    # نسخه‌ی «نمایشی» با تم روشن آبی بازرنگ می‌شود (scripts/report_theme.py)؛ فایل اصلی دانلودی
    # (reports/<کشور>/…) بایت‌به‌بایت دست‌نخورده می‌ماند.
    with open(dest, "wb") as f:
        f.write(reskin_html(raw.decode("utf-8")).encode("utf-8"))

    return {"title": title, "format": "html", "html_path": f"/report-html/{report_id}.html"}


def build_summary_report(path: str, is_pdf: bool, client: genai.Client) -> dict:
    text = extract_pdf_text(path) if is_pdf else extract_plain_text(path)
    interaction = client.interactions.create(
        model=GEMINI_MODEL,
        system_instruction=SUMMARY_EXTRACTION_SYSTEM_PROMPT,
        input=text,
    )
    return extract_json_object(interaction.output_text)


def load_manifest():
    if os.path.exists(MANIFEST_FILE):
        with open(MANIFEST_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    return []


def save_manifest(manifest):
    with open(MANIFEST_FILE, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)


def main():
    client = None
    needs_ai = any(r["type"] == "summary" for r in REPORTS)
    if needs_ai:
        api_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
        if not api_key:
            raise SystemExit("GEMINI_API_KEY تنظیم نشده — برای گزارش‌های خلاصه لازمه.")
        client = genai.Client(api_key=api_key)

    os.makedirs(PARSED_DIR, exist_ok=True)
    manifest = load_manifest()
    manifest = [m for m in manifest if not m.get("id", "").startswith("report-")]  # اجرای دوباره = جایگزینی

    for entry in REPORTS:
        src_path = os.path.join(SRC_DIR, entry["file"])
        if not os.path.exists(src_path):
            print(f"[WARN] فایل پیدا نشد: {src_path}")
            continue

        report_id = slugify_id(entry["file"], "report")
        is_pdf = entry["file"].lower().endswith(".pdf")
        is_html = entry["file"].lower().endswith(".html")
        parsed_path = os.path.join(PARSED_DIR, f"{report_id}.json")

        if entry["type"] == "detailed" and is_html:
            # خودبسنده و بدون AI‌ست، پس همیشه امن برای اجرای دوباره‌ست.
            parsed = build_html_report(src_path, report_id)
            title = parsed["title"] or entry["file"]
        elif entry["type"] == "detailed":
            if is_pdf:
                print(f"[WARN] {entry['file']}: نوع 'detailed' برای PDF پشتیبانی نمی‌شه، رد شد.")
                continue
            # قطعی و بدون AI‌ست، پس همیشه امن برای اجرای دوباره‌ست (فقط اگه
            # خود فایل docx عوض بشه چیزی تغییر می‌کنه).
            parsed = build_detailed_report(src_path, report_id)
            title = parsed["title"] or entry["file"]
        elif os.path.exists(parsed_path):
            # گزارش‌های خلاصه با Gemini غیرقطعی‌ان — اجرای دوباره ممکنه محتوای
            # قبلاً درست رو با یک خروجی متفاوت (یا در صورت خطای سهمیه، بدتر)
            # جایگزین کنه. اگه قبلاً ساخته شده، دوباره لمسش نمی‌کنیم؛ برای
            # بازسازی عمدی، فایل parsed را دستی حذف کنید.
            with open(parsed_path, "r", encoding="utf-8") as f:
                parsed = json.load(f)
            title = parsed.get("title") or entry["file"]
            print(f"[SKIP] {entry['country']} / {entry['file']}: قبلاً ساخته شده (خلاصه، غیرقطعی)")
        else:
            parsed = build_summary_report(src_path, is_pdf, client)
            title = parsed.get("title") or entry["file"]

        parsed_record = {
            "id": report_id,
            "title": title,
            "country": entry["country"],
            "product": entry_product(entry),
            "report_type": entry["type"],
            **parsed,
        }
        with open(parsed_path, "w", encoding="utf-8") as f:
            json.dump(parsed_record, f, ensure_ascii=False, indent=2)

        country_dir = os.path.join(REPORTS_DIR, entry["country"])
        os.makedirs(country_dir, exist_ok=True)
        dest_filename = entry["file"]
        dest_path = os.path.join(country_dir, dest_filename)
        shutil.copyfile(src_path, dest_path)

        docx_extra = {}
        if entry.get("docx"):
            docx_src = os.path.join(SRC_DIR, entry["docx"])
            if os.path.exists(docx_src):
                docx_dest = os.path.join(country_dir, entry["docx"])
                shutil.copyfile(docx_src, docx_dest)
                docx_extra = {
                    "docx_filename": entry["docx"],
                    "docx_relative_path": os.path.join(entry["country"], entry["docx"]).replace("\\", "/"),
                    "docx_size_bytes": os.path.getsize(docx_dest),
                }
            else:
                print(f"[WARN] فایل Word پیدا نشد: {docx_src}")

        manifest.append({
            "id": report_id,
            "title": title,
            "country": entry["country"],
            "product": entry_product(entry),
            "report_type": entry["type"],
            "original_filename": dest_filename,
            "relative_path": os.path.join(entry["country"], dest_filename).replace("\\", "/"),
            "size_bytes": os.path.getsize(dest_path),
            "uploaded_at": datetime.now(timezone.utc).isoformat(),
            "parsed_path": f"parsed/{report_id}.json",
            **docx_extra,
        })

        print(f"[OK] {entry['country']} / {entry['type']}: {title}")

    save_manifest(manifest)
    print(f"\n[DONE] {len(manifest)} گزارش در manifest ثبت شد.")


if __name__ == "__main__":
    main()
