"""
ورود لیست شرکت‌های هدف پاکستان (لیست_شرکتهای_هدف_پاکستان.xlsx، برگه‌ی «جدول پلتفرم» — ۵۲ خریدار بالقوه، دی ۱۴۰۵) به بانک شرکت‌ها.

  - برگه‌ی «تأییدنشده» (۳ شرکت) و «تولیدکنندگان رقیب» وارد بانک نمی‌شود؛ تولیدکنندگان در پروفایل رقیب پاکستان (competitors.json) هستند.
  - تطبیق با بانک فقط داخل پاکستان (هم‌نام یا هم‌دامنه). شرکت موجود دست نمی‌خورد.
  - ایمیل اول در email و بقیه در email_note؛ وضعیت تأیید و یادداشت فایل عیناً در source_note.

اجرا:  python scripts/import_pakistan_lists.py [--apply]
"""
import json
import os
import re
import sys

import openpyxl

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COMPANIES_FILE = os.path.join(BASE_DIR, "data", "companies.json")
XLSX = os.path.join(BASE_DIR, "گزارش", "لیست شرکتها", "لیست_شرکتهای_هدف_پاکستان.xlsx")
COUNTRY = "پاکستان"


def base_name(name):
    t = re.sub(r"\(.*?\)", " ", str(name or "")).lower()
    t = re.sub(r"\b(pvt|private|limited|ltd|co|company)\b", " ", t)
    return re.sub(r"[^a-z0-9]+", " ", t).strip()


def domain_of(url):
    t = re.sub(r"^https?://", "", str(url or "").strip().lower()).split("/")[0]
    return re.sub(r"^www\.", "", t)


def main():
    companies = json.load(open(COMPANIES_FILE, encoding="utf-8"))
    next_id = max(int(c["id"].split("-")[1]) for c in companies) + 1
    mine = [c for c in companies if c.get("country") == COUNTRY]
    names = {base_name(c.get("english_name")) for c in mine}
    domains = {domain_of(c.get("website")) for c in mine if c.get("website")}
    added, existing = [], []
    for row in openpyxl.load_workbook(XLSX, data_only=True)["جدول پلتفرم"].iter_rows(min_row=2, values_only=True):
        if not row[0]:
            continue
        name, country, industry, grade, potential, address, phone, email, site, status, note = (str(x).strip() if x else None for x in row[:11])
        assert country == COUNTRY, (name, country)
        if base_name(name) in names or (site and domain_of(site) in domains):
            existing.append(name)
            continue
        names.add(base_name(name))
        domains.add(domain_of(site))
        emails = [e.strip() for e in (email or "").split(";") if e.strip()]
        rec = {
            "country": COUNTRY,
            "english_name": name,
            "industry": industry,
            "target_grade": grade,
            "purchasing_potential": potential,
            "address": address,
            "phone": phone,
            "email": emails[0] if emails else None,
            "email_note": f"ایمیل دیگر: {'، '.join(emails[1:])}" if emails[1:] else None,
            "website": site,
            "source_note": " · ".join(x for x in ("لیست شرکت‌های هدف پاکستان (گزارش دی ۱۴۰۵)", status, note) if x),
            "id": f"company-{next_id}",
        }
        next_id += 1
        added.append({k: v for k, v in rec.items() if v})
    companies += added
    print(f"جدید {len(added)} (با ایمیل {sum(1 for c in added if c.get('email'))}) | از قبل در بانک {len(existing)} {existing}")
    if added:
        print(added[0]["id"], "تا", added[-1]["id"])
    if "--apply" not in sys.argv:
        print("[dry-run] چیزی نوشته نشد.")
        return
    crlf = b"\r\n" in open(COMPANIES_FILE, "rb").read(4096)
    out = json.dumps(companies, ensure_ascii=False, indent=2) + "\n"
    with open(COMPANIES_FILE, "w", encoding="utf-8", newline="") as f:
        f.write(out.replace("\n", "\r\n") if crlf else out)


if __name__ == "__main__":
    main()
