// نمایش قیمت‌های رصدشده در صفحه‌ی کشور/رقیب: ارقام و واحد فارسی، و فقط «آخرین» قیمت هر (محصول، نوع قیمت، منبع).
// چرا: price_history.json هر روز یک batch می‌گیره و بدون این تجمیع، یک قیمت یکسان ده‌ها بار در جدول تکرار می‌شد.

const CURRENCY_FA = { USD: "دلار", CNY: "یوان", RUB: "روبل", EUR: "یورو", TRY: "لیر", INR: "روپیه" };
const UNIT_FA = { mt: "تن", MT: "تن", ton: "تن", tons: "تن" };

const PRODUCT_FA = { "sodium bicarbonate": "جوش شیرین", "soda ash": "سود اش" };
const COUNTRY_FA = {
  China: "چین", Turkey: "ترکیه", "Turkey (Intratec)": "ترکیه", India: "هند", Brazil: "برزیل", USA: "آمریکا",
  Germany: "آلمان", Australia: "استرالیا", Singapore: "سنگاپور", Canada: "کانادا", Japan: "ژاپن", Russia: "روسیه",
};
const PRICE_TYPE_FA = { domestic: "داخلی", FOB: "FOB", CIF: "CIF" };

export const productFa = (p) => PRODUCT_FA[p] || p;
export const priceCountryFa = (c) => COUNTRY_FA[c] || c;
export const priceTypeFa = (t) => PRICE_TYPE_FA[t] || t;
export const priceUnitFa = (u) => UNIT_FA[u] || u || "تن";
/** فقط آدرس واقعی لینک می‌شود؛ ربات قیمت گاهی «N/A» به‌جای آدرس می‌نویسد. */
export const httpUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : null);

export function formatPrice(p) {
  if (p?.value == null || typeof p.value !== "number") return "—";
  const v = p.value.toLocaleString("fa-IR", { maximumFractionDigits: 2 });
  const cur = CURRENCY_FA[p.currency] || p.currency || "";
  const unit = UNIT_FA[p.unit] || p.unit || "";
  return `${v} ${cur}${unit ? `/${unit}` : ""}`.trim();
}

// آخرین رکورد هر (محصول، کشور، نوع قیمت، منبع)؛ رکورد بی‌مقدار (روزی که ربات عددی پیدا نکرده) نمایش داده نمی‌شود.
export function latestPricePerSource(rows) {
  const best = new Map();
  for (const r of rows) {
    if (typeof r.value !== "number") continue;
    const key = [r.product, r.country_or_region, r.price_type, r.source_name].join("|");
    const cur = best.get(key);
    if (!cur || (r.batch_date || "") > (cur.batch_date || "")) best.set(key, r);
  }
  return [...best.values()].sort((a, b) => `${a.product}${a.price_type}`.localeCompare(`${b.product}${b.price_type}`));
}

// واحد حجم ITC («Tons») → فارسی
export const unitFa = (u) => (u === "Tons" || u === "Ton" ? "تن" : u);
