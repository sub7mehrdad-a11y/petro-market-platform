import PageHeader from "../components/PageHeader";
import NewsletterClient from "./NewsletterClient";

export const metadata = { title: "ربات و خبرنامه" };

export default function NewsletterPage() {
  return (
    <div className="space-y-6">
      <PageHeader breadcrumb={[{ label: "داشبورد", href: "/" }, { label: "ربات و خبرنامه" }]} title="ربات و خبرنامه" subtitle="اعضای ربات تلگرام، پیش‌نمایش و ارسال خبرنامه" />
      <NewsletterClient />
    </div>
  );
}
