import Link from "next/link";
import PageHeader from "../../components/PageHeader";
import { getResearchQueue } from "@/lib/brain";
import { gregorianFa } from "@/lib/dateFormat";
import PrioritiesTable from "./PrioritiesTable";

export const metadata = { title: "اولویت تحقیق کشورها" };

const pct = (v) => `${Math.round(v * 100).toLocaleString("fa-IR")}٪`;
const num = (v) => v.toLocaleString("fa-IR", { maximumFractionDigits: 2 });

export default function PrioritiesPage() {
  const q = getResearchQueue();
  if (!q?.countries?.length) return <PageHeader title="اولویت تحقیق کشورها" subtitle="رتبه‌بندی هنوز ساخته نشده است." />;
  const { weights: w, factors: f, check } = q;
  return (
    <div>
      <PageHeader
        breadcrumb={[{ label: "داشبورد", href: "/" }, { label: "کشورها و اتحادیه‌ها", href: "/countries" }, { label: "اولویت تحقیق" }]}
        title="گزارش بعدی برای کدام کشور؟"
        subtitle={`${q.countries.length.toLocaleString("fa-IR")} کشوری که هنوز گزارش اختصاصی ندارند، به ترتیب ارزش پژوهش. آخرین محاسبه: ${gregorianFa(q.generated_at.slice(0, 10))}`}
      />
      <PrioritiesTable rows={q.countries} />
      <section className="card mt-6 p-5 text-sm leading-7">
        <h2 className="text-base font-bold">این رتبه چطور حساب می‌شود؟</h2>
        <ul className="mt-2 list-disc space-y-1 ps-5">
          <li>امتیاز از ۱۰۰: اندازه‌ی بازار {pct(w.size)}، نزدیکی به ایران {pct(w.proximity)}، تعرفه و توافق تجاری {pct(w.tariff)}، رشد واردات {pct(w.growth)}، ارزش واحد واردات {pct(w.price)}. این وزن‌ها قضاوت ما هستند، نه اندازه‌گیری.</li>
          <li>امتیاز کشور دارای ریسک تحریم و بانکی در {num(f.restricted)} و صادرکننده‌ی خالص در {num(f.net_exporter)} ضرب می‌شود.</li>
          <li>«بازه‌ی رتبه» نشان می‌دهد اگر وزن‌ها و ضریب‌ها تا ۴۰٪ تغییر کنند رتبه بین چه اعدادی می‌ماند. بازه‌ی باریک یعنی رتبه‌ی مطمئن‌تر.</li>
          <li>فاصله هوایی است (پایتخت تا نزدیک‌ترین بندر یا مرز ایران)، نه مسیر حمل. مصرف، برآورد از GDP است و فقط برای کشورهایی می‌آید که مدل برایشان معتبر است.</li>
          <li>بیرون از فهرست: {q.excluded.map((e) => `${e.country} (${e.reason})`).join("، ")}.</li>
        </ul>
        {check && (
          <p className="mt-3 rounded-lg bg-warning-soft p-3">
            این فهرست فقط می‌گوید کجا را اول پژوهش کنیم، نه کجا بفروشیم. همین فرمول روی {num(check.n)} کشور پژوهش‌شده همبستگی ضعیفی با امتیاز کامل داشت ({num(check.rho)} از ۱؛ بدون عامل رقابت {num(check.rho_without_competition)})،
            چون سهم رقبا و تناژ واقعی فقط با خود پژوهش معلوم می‌شود.
          </p>
        )}
        <p className="mt-3"><Link href="/ask" className="text-primary-hover hover:underline">رتبه‌بندی کشورهای پژوهش‌شده در مغز پلتفرم</Link></p>
      </section>
    </div>
  );
}
