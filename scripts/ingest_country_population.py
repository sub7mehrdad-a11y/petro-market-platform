"""
جمعیت + سطح درآمد + شاخص‌های اقتصادی پایه‌ی کشورها از World Bank Open Data
API (رایگان، بدون کلید) — برای برآورد «بازار مصرف تخمینی» و نمایش پروفایل
اقتصادی هر کشور در web/lib/data.js.

۲۰۲۶-۰۹-۲۶: به درخواست کاربر، سه شاخص دیگر هم اضافه شد (علاوه‌بر جمعیت):
درصد جمعیت شهرنشین، تولید ناخالص داخلی سرانه، و تولید ناخالص داخلی کل —
همون منبع (World Bank)، همون الگوی mrv=1 (آخرین سال موجود هر کشور).

چرا سطح درآمد هم لازم شد (نه فقط جمعیت): نسخه‌ی اول فقط با میانگین جهانی
(۰.۸۴ کیلوگرم/نفر) برای همه‌ی کشورهای بدون رقم مستقیم ضرب می‌شد؛ کاربر درست
گفت تلورانسش زیاده — یک کشور اروپایی و یک کشور کم‌درآمد آفریقایی نباید عدد
یکسان بگیرن. طبقه‌بندی رسمی درآمد World Bank (High/Upper-middle/Lower-middle/
Low income) دقیقاً همون سه‌سطحی رو می‌ده که کاربر خواست: توسعه‌یافته (HIC)،
در حال توسعه (UMC+LMC)، کم‌درآمد/عمدتاً آفریقا (LIC).

چرا World Bank (نه REST Countries که قبلاً امتحان شد): نسخه‌ی رایگان
restcountries.com منسوخ شده و به کلید/نسخه‌ی جدید نیاز داره؛ World Bank API
کاملاً باز و پایداره و مستقیم «آخرین سال موجود» رو با mrv=1 می‌ده.

دو فراخوانی لازمه، نه یکی:
  - /v2/country                              → متادیتای کشور (iso2Code, region)
    فقط این یکی مشخص می‌کنه کدام ردیف واقعاً یک کشوره، نه تجمیع منطقه‌ای
    (مثل «Arab World» یا «High income») — endpoint شاخص این تفکیک رو نداره.
  - /v2/country/all/indicator/SP.POP.TOTL؟mrv=1  → جمعیت، آخرین سال موجود هر کشور

دو تا رو با کد سه‌حرفی ISO (iso3) به هم وصل می‌کنیم، بعد iso2Code رو به نام
فارسی استاندارد سایت (از country_name_map.json، همون منبع مشترک بقیه‌ی
ingest ها) نگاشت می‌کنیم.
"""

import os
import sys
import json
import urllib.request

BASE_DIR = os.path.dirname(os.path.dirname(__file__))
NAME_MAP_FILE = os.path.join(os.path.dirname(__file__), "country_name_map.json")
OUTPUT_FILE = os.path.join(BASE_DIR, "data", "country_population.json")

COUNTRY_LIST_URL = "https://api.worldbank.org/v2/country?format=json&per_page=400"
POP_URL = "https://api.worldbank.org/v2/country/all/indicator/SP.POP.TOTL?mrv=1&format=json&per_page=400"
URBAN_PCT_URL = "https://api.worldbank.org/v2/country/all/indicator/SP.URB.TOTL.IN.ZS?mrv=1&format=json&per_page=400"
GDP_PER_CAPITA_URL = "https://api.worldbank.org/v2/country/all/indicator/NY.GDP.PCAP.CD?mrnev=1&format=json&per_page=400"
GDP_TOTAL_URL = "https://api.worldbank.org/v2/country/all/indicator/NY.GDP.MKTP.CD?mrnev=1&format=json&per_page=400"

# ارزش افزوده‌ی صنعت ساخت (کل، دلار جاری)؛ سرانه = تقسیم بر جمعیت همان سال. فقط برای برآورد دوم مصرف (consumption_model.py)
MANUFACTURING_URL = "https://api.worldbank.org/v2/country/all/indicator/NV.IND.MANF.CD?mrnev=1&format=json&per_page=400"
POP_HISTORY_URL = "https://api.worldbank.org/v2/country/all/indicator/SP.POP.TOTL?date=2015:2035&format=json&per_page=20000"
MANUFACTURING_MAX_AGE = 5  # سال نسبت به سال GDP؛ رقم کهنه‌تر کنار گذاشته می‌شود

# HIC=High income, UMC/LMC=Upper/Lower-middle income, LIC=Low income (طبقه‌بندی رسمی World Bank)
INCOME_TO_TIER = {
    "HIC": "developed",
    "UMC": "developing",
    "LMC": "developing",
    "LIC": "least_developed",
}


def fetch_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def merge_indicator(result, real_countries, iso2_to_fa, rows, value_key, year_key):
    """رکورد یک شاخص World Bank (mrv=1) رو توی result موجود ادغام می‌کنه —
    فقط برای کشورهایی که از قبل توی result هستن (یعنی جمعیت‌شون شناخته شده)."""
    matched = 0
    for row in rows:
        iso3 = row.get("countryiso3code")
        if not iso3 or iso3 not in real_countries or row.get("value") is None:
            continue
        meta = real_countries[iso3]
        fa = iso2_to_fa.get(meta["iso2Code"].lower())
        if not fa or fa not in result:
            continue
        result[fa][value_key] = row["value"]
        result[fa][year_key] = int(row["date"])
        matched += 1
    return matched


def add_manufacturing(result, real_countries, iso2_to_fa):
    """manufacturing_per_capita_usd (دلار، گردشده) و سالش را برای کشورهای دارای رقم تازه می‌گذارد."""
    pop = {(r["countryiso3code"], r["date"]): r["value"] for r in fetch_json(POP_HISTORY_URL)[1] if r.get("value")}
    for v in result.values():
        v.pop("manufacturing_per_capita_usd", None)
        v.pop("manufacturing_year", None)
    n = 0
    for row in fetch_json(MANUFACTURING_URL)[1]:
        iso3, value = row.get("countryiso3code"), row.get("value")
        people = pop.get((iso3, row.get("date")))
        if iso3 not in real_countries or not value or value <= 0 or not people:
            continue
        rec = result.get(iso2_to_fa.get(real_countries[iso3]["iso2Code"].lower()))
        year = int(row["date"])
        if not rec or (rec.get("gdp_per_capita_year") or 0) - year > MANUFACTURING_MAX_AGE:
            continue
        rec["manufacturing_per_capita_usd"] = round(value / people)
        rec["manufacturing_year"] = year
        n += 1
    return n


def save(result):
    os.makedirs(os.path.dirname(OUTPUT_FILE), exist_ok=True)
    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)


def main(only_manufacturing=False):
    with open(NAME_MAP_FILE, "r", encoding="utf-8") as f:
        name_map = json.load(f)
    # iso2 (کوچک) -> نام فارسی، برای نگاشت معکوس
    iso2_to_fa = {info["iso2"]: info["fa"] for info in name_map.values() if info.get("iso2")}

    print("[INFO] گرفتن فهرست کشورها از World Bank ...")
    _meta, countries = fetch_json(COUNTRY_LIST_URL)
    real_countries = {c["id"]: c for c in countries if c["region"]["value"] != "Aggregates"}
    print(f"[OK] {len(real_countries)} کشور واقعی (غیر از تجمیع‌های منطقه‌ای).")

    if only_manufacturing:  # بقیه‌ی شاخص‌های ثبت‌شده دست نمی‌خورد
        with open(OUTPUT_FILE, "r", encoding="utf-8") as f:
            result = json.load(f)
        print(f"[OK] صنعت ساخت سرانه: {add_manufacturing(result, real_countries, iso2_to_fa)} کشور.")
        save(result)
        return

    print("[INFO] گرفتن آمار جمعیت (آخرین سال موجود هر کشور) ...")
    _meta2, pop_rows = fetch_json(POP_URL)

    result = {}
    unmapped = []
    for row in pop_rows:
        iso3 = row.get("countryiso3code")
        if not iso3 or iso3 not in real_countries or row.get("value") is None:
            continue
        meta = real_countries[iso3]
        iso2 = meta["iso2Code"].lower()
        fa = iso2_to_fa.get(iso2)
        if not fa:
            unmapped.append((meta["name"], iso2))
            continue
        income_id = meta.get("incomeLevel", {}).get("id")
        result[fa] = {
            "population": row["value"],
            "year": int(row["date"]),
            "income_level": meta.get("incomeLevel", {}).get("value"),
            "tier": INCOME_TO_TIER.get(income_id),  # developed | developing | least_developed | None (نامشخص)
        }

    if unmapped:
        print(f"[WARN] {len(unmapped)} کشور بدون نگاشت فارسی (رد شدند): {unmapped[:10]}...")

    print("[INFO] گرفتن درصد جمعیت شهرنشین ...")
    _meta3, urban_rows = fetch_json(URBAN_PCT_URL)
    n = merge_indicator(result, real_countries, iso2_to_fa, urban_rows, "urban_pct", "urban_pct_year")
    print(f"[OK] {n} کشور.")

    print("[INFO] گرفتن تولید ناخالص داخلی سرانه ...")
    _meta4, gdp_pc_rows = fetch_json(GDP_PER_CAPITA_URL)
    n = merge_indicator(result, real_countries, iso2_to_fa, gdp_pc_rows, "gdp_per_capita_usd", "gdp_per_capita_year")
    print(f"[OK] {n} کشور.")

    print("[INFO] گرفتن تولید ناخالص داخلی کل ...")
    _meta5, gdp_total_rows = fetch_json(GDP_TOTAL_URL)
    n = merge_indicator(result, real_countries, iso2_to_fa, gdp_total_rows, "gdp_total_usd", "gdp_total_year")
    print(f"[OK] {n} کشور.")

    print(f"[OK] صنعت ساخت سرانه: {add_manufacturing(result, real_countries, iso2_to_fa)} کشور.")
    save(result)

    print(f"\n[DONE] جمعیت {len(result)} کشور در {OUTPUT_FILE} ذخیره شد.")


if __name__ == "__main__":
    main(only_manufacturing="--only-manufacturing" in sys.argv)
