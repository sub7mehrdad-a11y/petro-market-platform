import Link from "next/link";
import {
  getFlatPriceRecords, getNewsAnalysis, getTradeMapForCountry, getIranExports,
  getGlobalMarketShareHistory, getIntratecMonthly,
} from "@/lib/data";
import PriceSection from "./components/PriceSection";
import IntratecSampleCard from "./components/IntratecSampleCard";
import NewsBoxCard from "./components/NewsBoxCard";
import ImpactBadge from "./components/ImpactBadge";
import BrainAlerts from "./components/BrainAlerts";
import KpiRow from "./components/KpiRow";
import PageHeader from "./components/PageHeader";
import PrintButton from "./components/PrintButton";
import MarketShareTrend from "./components/MarketShareTrend";

const BASE_FOB_USD = 250;

// ارقام لاتین سال را فارسی می‌کند؛ toLocaleString برای سال جداکننده‌ی
// هزارگان می‌گذارد (۲٬۰۲۱) که برای سال غلط است.
const faDigits = (n) => String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]);
const BICARBONATE_HIGHLIGHTS = [
  { country: "China", priceType: "FOB" },
  { country: "Turkey", priceType: "FOB" },
  { country: "Brazil", priceType: "CIF" },
  { country: "India", priceType: "CIF" },
];

const SODA_ASH_HIGHLIGHTS = [
  { country: "China", priceType: "FOB" },
  { country: "India", priceType: "CIF" },
  { country: "USA", priceType: "CIF" },
];

export default function DashboardPage() {
  const rows = getFlatPriceRecords();
  const news = getNewsAnalysis();
  const latestNews = news.slice(0, 6);

  // آمار کلیدی — همه از داده‌ی واقعی؛ اگر منبعی نبود، کارتش ساخته نمی‌شود.
  const turkey = getTradeMapForCountry("ترکیه");
  const china = getTradeMapForCountry("چین");

  const tradeMapCards = [
    { c: turkey, name: "ترکیه", href: "/competitors/turkey", note: "رقیب نزدیک لجستیکی" },
    { c: china, name: "چین", href: "/competitors/china", note: "بزرگ‌ترین تولیدکننده‌ی جهان" },
  ]
    .filter(({ c }) => c?.export_trend?.cagr_pct != null && c?.exports_2025?.value_usd_k != null)
    .map(({ c, name, href, note }) => ({
      label: `صادرات ${name} (۲۰۲۵)`,
      // عدد اصلی: ارزش صادرات. درصد رشد به نشان بالای کارت می‌رود تا عدد
      // دوبار تکرار نشود (ایراد پاس قبلی).
      value: (c.exports_2025.value_usd_k / 1000).toLocaleString("fa-IR", {
        maximumFractionDigits: c.exports_2025.value_usd_k < 10000 ? 2 : 1,
      }),
      unit: "میلیون دلار",
      deltaPct: c.export_trend.cagr_pct,
      spark: c.export_trend.values_usd_k,
      hint: `${note} · رشد سالانه‌ی ${faDigits(c.export_trend.first_year)}–${faDigits(c.export_trend.last_year)}`,
      href,
    }));

  // کارت ایران عمداً از ITC Trade Map نمی‌آد (اون آمار برای ایران به‌شدت
  // ناقص/غلطه، چون گزارش‌دهی رسمی ایران به نهادهای بین‌المللی محدوده) — طبق
  // درخواست صریح کاربر، مستقیم از آمار گمرک جمهوری اسلامی ایران (همون فایل
  // iran_exports.json که IranExportSection هم روی صفحه‌ی کشور ایران استفاده
  // می‌کنه) ساخته می‌شه. سال ۱۴۰۴ فقط ۱۰ ماهه‌ست، پس به‌جای درصد رشد گمراه‌کننده
  // (مقایسه‌ی ۱۰ ماهه با سال کامل)، بدون نشان درصد نمایش داده می‌شه و رقم سال
  // کامل قبلی توی یادداشت میاد.
  const iranExports = getIranExports();
  const iranAnnual = iranExports?.annual_totals || [];
  const iranLatest = iranAnnual[iranAnnual.length - 1];
  const iranPrevFull = iranAnnual.length >= 2 ? iranAnnual[iranAnnual.length - 2] : null;

  const iranCard = iranLatest?.value_usd
    ? {
        label: iranLatest.months_covered
          ? `صادرات ایران (۱۴۰۴، ${faDigits(iranLatest.months_covered)} ماهه)`
          : `صادرات ایران (${faDigits(iranLatest.year_fa)})`,
        value: (iranLatest.value_usd / 1_000_000).toLocaleString("fa-IR", { maximumFractionDigits: 1 }),
        unit: "میلیون دلار",
        spark: iranAnnual.map((y) => y.value_usd).filter((v) => v != null),
        hint: iranPrevFull
          ? `جایگاه ما در بازار جهانی · طبق گمرک ایران (نه ITC) · سال کامل ${faDigits(
              iranPrevFull.year_fa
            )}: ${(iranPrevFull.value_usd / 1_000_000).toLocaleString("fa-IR", {
              maximumFractionDigits: 1,
            })} میلیون دلار`
          : "جایگاه ما در بازار جهانی · طبق گمرک ایران (نه ITC)",
        href: "/countries/ایران",
      }
    : null;

  const globalShareHistory = getGlobalMarketShareHistory();

  const kpiCards = [
    {
      label: "قیمت پایه‌ی مرجع FOB ما",
      value: BASE_FOB_USD.toLocaleString("fa-IR"),
      unit: "دلار/تن",
      hint: "مبنای هزینه‌یابی صادراتی جوش شیرین پارس",
      accent: true,
    },
    ...tradeMapCards,
    iranCard,
  ].filter(Boolean);

  return (
    <div className="space-y-8">
      <PageHeader
        actions={<PrintButton />}
        title="داشبورد بازار"
        subtitle="وضعیت قیمت جهانی، رقبا و روند بازار جوش شیرین — به‌روزرسانی خودکار روزانه"
      />

      <KpiRow cards={kpiCards} />

      <BrainAlerts />

      <p className="text-xs text-warning bg-warning-soft border border-warning rounded-md px-3 py-2 inline-block">
        توجه: قیمت‌های «داخلی» (ارز محلی) و «CIF» با «FOB» دلاری قابل مقایسه‌ی مستقیم نیستند — نوع هر قیمت کنارش برچسب‌گذاری شده.
      </p>

      <PriceSection
        title="جوش شیرین (سدیم بی‌کربنات)"
        product="sodium bicarbonate"
        highlightSpecs={BICARBONATE_HIGHLIGHTS}
        allRows={rows}
      />

      <IntratecSampleCard records={getIntratecMonthly()} />

      <PriceSection
        title="سود اش (Soda Ash)"
        note="ماده‌ی اولیه‌ی مرتبط — سیگنال روند برای جوش شیرین"
        product="soda ash"
        highlightSpecs={SODA_ASH_HIGHLIGHTS}
        allRows={rows}
      />

      {globalShareHistory && (
        <MarketShareTrend data={globalShareHistory} title="روند سهم صادرکنندگان بزرگ از بازار جهانی" />
      )}

      <section aria-labelledby="home-news-title">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="home-news-title" className="text-lg font-bold">مهم‌ترین تحلیل‌های خبری</h2>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-text-muted" aria-label="راهنمای رنگ‌ها">
            <ImpactBadge impact="opportunity" withHint={false} />
            <ImpactBadge impact="threat" withHint={false} />
            <ImpactBadge impact="neutral" withHint={false} />
            <span>برآورد اثر هر خبر بر جایگاه ما</span>
          </div>
        </div>
        {latestNews.length === 0 ? (
          <div className="card p-5 text-sm text-text-muted">هنوز تحلیلی ثبت نشده.</div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {latestNews.map((entry, i) => (
              <NewsBoxCard key={i} entry={entry} />
            ))}
          </div>
        )}
        <Link href="/news" className="inline-block mt-4 text-sm text-primary hover:underline">
          مشاهده‌ی همه‌ی اخبار تحلیلی ←
        </Link>
      </section>
    </div>
  );
}
