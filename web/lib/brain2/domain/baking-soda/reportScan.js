// مقایسه‌ی متن یک گزارش با داده‌های ثبت‌شده‌ی پلتفرم، فقط با کد (هیچ متنی به هوش مصنوعی یا بیرون نمی‌رود؛ گزارش محرمانه هم با همین سنجیده می‌شود).
// عمداً سخت‌گیر است: فقط جمله‌ای که روشن بگوید «واردات/مصرف/سرانه‌ی کشور X برابر N» خوانده می‌شود. جمله‌ی مبهم رد می‌شود، پس نبود هشدار
// به معنی تأیید گزارش نیست.

const FA = "۰۱۲۳۴۵۶۷۸۹", AR = "٠١٢٣٤٥٦٧٨٩";
const norm = (s) => String(s || "")
  .replace(/[۰-۹]/g, (d) => FA.indexOf(d)).replace(/[٠-٩]/g, (d) => AR.indexOf(d))
  .replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\u200c\u200e\u200f]/g, " ")
  .replace(/(\d)[٬,](?=\d{3}(?!\d))/g, "$1").replace(/٫/g, ".").replace(/[ \t]+/g, " ");
const LETTER = "ء-یپچژگک";

const NOISE = /ماهانه|گندم|انگلستان|کران |ماهه|هر ماه|ظرفیت|صادرات|صادر |بکینگ|دارویی|دیالیز|گرید|سناریو|نظری|بیمار|پتانسیل|سهم|خرده|نان|آرد|لبنی|شوینده|دام|ثبت نشده|بیش از|کمتر از|حداقل|حداکثر|سقف|کف|افزایش|کاهش|تفاوت|اختلاف|پیش بینی|هدف|گمرک ایران|از ایران|از چین|از ترکیه|از روسیه|از هند|سودا اش|کاستیک|آینه|کشور صادرکننده|تأمین|فقط|تنها|بخش|منهای|به علاوه|صادرکننده|جلسه|نوبت|درمان|سه ماه|شش ماه|بهار|تابستان|پاییز|زمستان|نیست|×/;

const findCountries = (s, names) => names.filter(({ re }) => re.test(s)).map((n) => n.name);
const compile = (names) => names.map((name) => ({ name, re: new RegExp(`(^|[^${LETTER}])${norm(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![${LETTER}])`) }));
const tons = (n, unit) => Number(n) * (unit === "هزار" ? 1000 : unit === "میلیون" ? 1e6 : 1);

/** ادعاهای عددی روشن متن: [{country, metric, value, year, quote}] */
export function extractFigures(text, { countryNames, defaultCountry = null }) {
  const names = compile(countryNames);
  const out = [];
  if (!/جوش ?شیرین|بی ?کربنات|283630/.test(norm(text))) return out;
  for (const raw of norm(text).split(/[\n؛]|\.(?=\s)|؟/)) {
    const s = raw.trim();
    if (s.length < 12 || s.length > 260 || NOISE.test(s)) continue;
    const found = findCountries(s, names);
    const country = found.length === 1 ? found[0] : found.length === 0 ? defaultCountry : null;
    if (!country) continue;
    const imp = /واردات/.test(s), cons = /مصرف/.test(s);
    const years = [...new Set([...s.matchAll(/(?<!\d)(20[12]\d)(?!\d)/g)].map((m) => Number(m[1])))];
    const push = (metric, value, year) => { if (value > 0) out.push({ country, metric, value, year, quote: s.slice(0, 200) }); };

    if (/سرانه/.test(s)) {
      if (!/مصرف سرانه|سرانه ی? ?مصرف/.test(s) || /درآمد|تولید ناخالص|GDP/i.test(s)) continue;
      const m = [...s.matchAll(/(\d+(?:\.\d+)?) ?(کیلوگرم|کیلو|گرم)/g)];
      if (m.length === 1 && !/\d ?(تا|-|–) ?\d/.test(s)) push("per_capita_kg", Number(m[0][1]) / (m[0][2] === "گرم" ? 1000 : 1), years.length === 1 ? years[0] : null);
      continue;
    }
    if (imp === cons) continue; // هیچ‌کدام یا هر دو: مبهم
    if (imp && names.some(({ name }) => new RegExp(`(^|\\s)از ${norm(name)}(?![${LETTER}])`).test(s))) continue; // «واردات از X» = سهم یک مبدأ، نه کل
    const metric = imp ? "imports_tons" : "consumption_tons";
    const pairs = [...s.matchAll(/(\d+(?:\.\d+)?) ?(هزار|میلیون)? ?تن ?\((20[12]\d)\)/g)];
    if (pairs.length) { for (const p of pairs) push(metric, tons(p[1], p[2]), Number(p[3])); continue; }
    const all = [...s.matchAll(/(\d+(?:\.\d+)?) ?(هزار|میلیون)? ?تن(?![ء-ی])/g)];
    if (all.length !== 1 || years.length > 1 || /\d ?(تا|-|–) ?\d+(\.\d+)? ?(هزار|میلیون)? ?تن/.test(s)) continue;
    push(metric, tons(all[0][1], all[0][2]), years[0] ?? null);
  }
  return out;
}

const LABEL = { imports_tons: "واردات", consumption_tons: "مصرف", per_capita_kg: "مصرف سرانه" };
const UNIT = { imports_tons: "تن", consumption_tons: "تن", per_capita_kg: "کیلوگرم" };

/**
 * known: { [country]: { imports_tons: [{value, year, source}], ... } }
 * هشدار فقط وقتی عدد گزارش با «همه‌ی» رقم‌های ثبت‌شده ناهمخوان باشد:
 *   همان سال ← اختلاف بیش از sameYear؛ سال نامعلوم یا تازه‌تر ← بیش از otherYear برابر؛ سال قدیمی‌تر ← مقایسه نمی‌شود.
 */
export function compareFigures(figures, known, { sameYear = 1.3, otherYear = 2 } = {}) {
  const out = new Map();
  for (const f of figures) {
    const list = (known[f.country]?.[f.metric] || []).filter((k) => k.value > 0);
    if (!list.length) continue;
    const exact = f.year ? list.filter((k) => k.year === f.year) : [];
    const newest = Math.max(...list.map((k) => k.year || 0));
    if (f.year && !exact.length && newest && f.year < newest) continue;
    const base = exact.length ? exact : list;
    const limit = exact.length ? sameYear : otherYear;
    const spread = (k) => Math.max(f.value, k.value) / Math.min(f.value, k.value);
    const near = [...base].sort((a, b) => spread(a) - spread(b))[0];
    if (spread(near) <= limit) continue;
    const key = `${f.country}|${f.metric}|${f.year || ""}|${f.value}`;
    if (!out.has(key)) out.set(key, {
      country: f.country, metric: f.metric, label: LABEL[f.metric], unit: UNIT[f.metric], value: f.value, year: f.year, known_value: near.value, known_year: near.year || null,
      known_source: near.source, spread: Math.round(spread(near) * 10) / 10, quote: f.quote,
    });
  }
  // اگر همان متن جای دیگری برای همان کشور و سنجه (و همان سال، یا وقتی سال نیامده) عددِ همخوان دارد، عدد ناهمخوان به‌احتمال زیاد تعریف دیگری است
  const agrees = (a) => figures.some((f) => f.country === a.country && f.metric === a.metric && (f.year === a.year || !a.year)
    && (known[f.country][f.metric] || []).some((k) => Math.max(f.value, k.value) / Math.min(f.value, k.value) <= 1.05));
  return [...out.values()].map((a) => ({ ...a, report_also_agrees: agrees(a) }));
}
