import BotApp from "./BotApp";
import "./bot-app.css";

export const metadata = { title: "گزارش بازار سپهران شیمی", robots: { index: false } };
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function Page() {
  return <BotApp />;
}
