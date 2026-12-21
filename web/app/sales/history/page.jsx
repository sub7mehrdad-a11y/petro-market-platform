import HistoryClient from "./HistoryClient";

// مقایسه‌ی سالانه‌ی فروش (فهرست سفارش‌های سال‌های قبل + گزارش امسال). فقط نقش «بازرگانی» (proxy.js).
export const dynamic = "force-dynamic";
export const metadata = { title: "مقایسه‌ی سالانه‌ی فروش" };

export default function HistoryPage() {
  return <HistoryClient />;
}
