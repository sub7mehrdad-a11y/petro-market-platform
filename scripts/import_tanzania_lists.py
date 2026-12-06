"""
ورود لیست شرکت‌های هدف و نمایشگاه‌های تانزانیا (پوشه‌ی «تحلیل بازار تانزانیا»، آذر ۱۴۰۵) به پلتفرم.

شرکت‌ها (لیست_شرکتهای_هدف_تانزانیا.xlsx — ۶ شرکت):
  - در این فایل هیچ ایمیل و تلفنی نیست و ستون «وضعیت راستی‌آزمایی» می‌گوید تماس رسمی هنوز تکمیل نشده؛ پس همه‌ی شرکت‌ها
    بدون ایمیل/تلفن وارد می‌شوند (نه رد؛ برخلاف کویت که ایمیل داشتند) و آن وضعیت عیناً در source_note می‌آید. ایمیل را تیم بازرگانی
    باید از سایت رسمی تکمیل کند.
  - تطبیق با بانک فقط داخل خود تانزانیا (هم‌نام/هم‌دامنه) است، نه کل بانک: گروه Bakhresa از قبل با شعبه‌ی کنیا (هم‌دامنه) در بانک
    هست و تطبیق سراسری رکورد تانزانیا را با آن یکی می‌گرفت و ثبت نمی‌شد.
  - گرید با نگاشت صریح بر پایه‌ی «حوزه‌ی فعالیت» همان فایل؛ بدون «پتانسیل خرید» (فایل ندارد و حدس نمی‌زنیم).
نمایشگاه‌ها (لیست_نمایشگاههای_تجاری_تانزانیا.xlsx — ۳ نمایشگاه): همه «تأیید نشده از سایت برگزارکننده» ⇒ date_status؛ ارقام لاتین زمان فارسی می‌شود.
  نمایشگاه هم‌نام+هم‌کشور از قبل باشد دست نمی‌خورد.

اجرا:
    python scripts/import_tanzania_lists.py            # dry-run
    python scripts/import_tanzania_lists.py --apply
"""

import argparse
import json
import os
import re
import sys

import openpyxl

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COMPANIES_FILE = os.path.join(BASE_DIR, "data", "companies.json")
EXHIBITIONS_FILE = os.path.join(BASE_DIR, "data", "exhibitions.json")
SRC_DIR = os.path.join(BASE_DIR, "گزارش")
COMPANIES_XLSX = os.path.join(SRC_DIR, "لیست شرکتها", "لیست_شرکتهای_هدف_تانزانیا.xlsx")
EXHIBITIONS_XLSX = os.path.join(SRC_DIR, "لیست نمایشگاه ها", "لیست_نمایشگاههای_تجاری_تانزانیا.xlsx")
COUNTRY = "تانزانیا"

# گرید هر شرکت بر پایه‌ی «حوزه‌ی فعالیت» همان فایل (کلید: نام انگلیسی)
GRADE = {
    "Medical Stores Department (MSD)": "دارویی",
    "Bakhresa Group": "خوراکی – نانوایی",
    "Brenntag Tanzania": "صنعتی – توزیع مواد شیمیایی",
    "Silverlands Tanzania": "دام و طیور",
    "Chemi & Cotex Industries (Simba Chef)": "خانگی – بی‌کربنات و بکینگ پودر",
    "International Tanfeeds": "دام و طیور",
}
FA = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")


def base_name(name):
    t = re.sub(r"\(.*?\)", " ", str(name or "")).lower()
    return re.sub(r"[^a-z0-9؀-ۿ]+", " ", t).strip()


def domain_of(url):
    t = re.sub(r"^https?://", "", str(url or "").strip().lower()).split("/")[0]
    return re.sub(r"^www\.", "", t)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    companies = json.load(open(COMPANIES_FILE, encoding="utf-8"))
    next_id = max(int(c["id"].split("-")[1]) for c in companies) + 1
    mine = [c for c in companies if c.get("country") == COUNTRY]
    by_name = {base_name(c.get("english_name")): c for c in mine}
    by_domain = {domain_of(c.get("website")): c for c in mine if c.get("website")}

    ws = openpyxl.load_workbook(COMPANIES_XLSX, data_only=True).worksheets[0]
    added, existing = [], []
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row[0]:
            continue
        name, activity, city, site, email, phone, status = (tuple(row) + (None,) * 7)[:7]
        name = str(name).strip()
        if base_name(name) in by_name or (site and domain_of(site) in by_domain):
            existing.append(name)
            continue
        rec = {
            "country": COUNTRY,
            "english_name": name,
            "industry": str(activity or "").strip() or None,
            "target_grade": GRADE.get(name, "نامشخص"),
            "address": str(city or "").strip() or None,
            "phone": str(phone).strip() if phone else None,
            "email": str(email).strip() if email else None,
            "website": str(site).strip() if site else None,
            "source_note": " · ".join(x for x in ("لیست شرکت‌های هدف تانزانیا (گزارش آذر ۱۴۰۵)", f"راستی‌آزمایی: {str(status).strip()}" if status else None) if x),
            "id": f"company-{next_id}",
        }
        next_id += 1
        rec = {k: v for k, v in rec.items() if v}
        added.append(rec)
        companies.append(rec)

    exhibitions = json.load(open(EXHIBITIONS_FILE, encoding="utf-8"))
    ex_by = {(base_name(e["name"]), e["country"]) for e in exhibitions}
    ex_next = max(int(e["id"].split("-")[1]) for e in exhibitions) + 1
    ws = openpyxl.load_workbook(EXHIBITIONS_XLSX, data_only=True).worksheets[0]
    ex_added, ex_existing = [], []
    for r in ws.iter_rows(min_row=2, values_only=True):
        if not r[0]:
            continue
        name, focus, city, timing, status = (tuple(r) + (None,) * 5)[:5]
        name = str(name).strip()
        if (base_name(name), COUNTRY) in ex_by:
            ex_existing.append(name)
            continue
        rec = {"country": COUNTRY, "source_file": os.path.basename(EXHIBITIONS_XLSX), "name": name,
               "focus": str(focus or "").strip(), "location": f"{str(city or '').strip()}، تانزانیا".strip("، "),
               "date": str(timing or "").strip().translate(FA), "id": f"exhibition-{ex_next}"}
        if status and "تأیید نشده" in str(status):
            rec["date_status"] = "تأییدنشده (از سایت برگزارکننده)"
        ex_next += 1
        ex_added.append(rec)
        exhibitions.append(rec)

    print(f"شرکت‌ها: جدید {len(added)} | از قبل در تانزانیا {len(existing)} {existing}")
    for c in added:
        print(f"   جدید: {c['id']} {c['english_name']} | {c.get('target_grade')} | {c.get('address', '—')} | {c.get('website', '—')}")
    print(f"نمایشگاه‌ها: جدید {len(ex_added)} | از قبل {len(ex_existing)} {ex_existing}")
    for e in ex_added:
        print(f"   جدید: {e['id']} {e['name']} | {e['location']} | {e['date']} | {e.get('date_status', '')}")
    if not args.apply:
        print("\n[dry-run] چیزی نوشته نشد.")
        return
    for path, data in ((COMPANIES_FILE, companies), (EXHIBITIONS_FILE, exhibitions)):
        crlf = b"\r\n" in open(path, "rb").read(4096)
        out = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
        with open(path, "w", encoding="utf-8", newline="") as f:
            f.write(out.replace("\n", "\r\n") if crlf else out)
    print("\n[DONE] نوشته شد.")


if __name__ == "__main__":
    main()
