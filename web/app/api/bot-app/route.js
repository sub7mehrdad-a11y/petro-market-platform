import { NextResponse } from "next/server";
import * as C from "@/lib/bot/content";
import { sendReport } from "@/lib/bot/handlers";
import { setMember } from "@/lib/bot/store";
import { memberFromRequest } from "@/lib/bot/webapp";

// داده‌ی مینی‌اپ تلگرام. ورود سایت (کوکی) اینجا کاربرد ندارد؛ هر درخواست با امضای تلگرام و عضو فعال بودن سنجیده می‌شود.
export const dynamic = "force-dynamic";
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const lastSend = new Map();

export async function GET(request) {
  const { member, error, status } = memberFromRequest(request);
  if (!member) return json({ error }, status);
  const q = request.nextUrl.searchParams;
  switch (q.get("view")) {
    case "home": return json({ me: { name: member.name, weekly: member.weekly, daily: member.daily }, headline: C.weekHeadline(), prices: C.keyPrices(), news: C.news({ days: 7 }).slice(0, 4).map(C.newsView), markets: C.markets().slice(0, 5) });
    case "prices": return json({ prices: C.prices().filter((p) => p.currency === "USD") });
    case "news": return json({ news: C.news({ days: 14 }).slice(0, 40).map(C.newsView) });
    case "markets": return json({ markets: C.markets(), competitors: C.competitors() });
    case "country": { const v = C.countryView(q.get("id") || ""); return v ? json(v) : json({ error: "این کشور پیدا نشد." }, 404); }
    case "competitor": { const v = C.competitorView(q.get("id") || ""); return v ? json(v) : json({ error: "این رقیب پیدا نشد." }, 404); }
    case "reports": return json({ reports: C.reports() });
    default: return json({ error: "نامعتبر" }, 400);
  }
}

export async function POST(request) {
  const { member, error, status } = memberFromRequest(request);
  if (!member) return json({ error }, status);
  const b = await request.json().catch(() => ({}));
  if (b.action === "settings" && ["weekly", "daily"].includes(b.key)) {
    const m = setMember(member.id, { [b.key]: b.value === true });
    return json({ weekly: m.weekly, daily: m.daily });
  }
  if (b.action === "send_report") {
    if (Date.now() - (lastSend.get(member.id) || 0) < 3000) return json({ error: "کمی صبر کنید و دوباره بزنید." }, 429);
    lastSend.set(member.id, Date.now());
    const r = await sendReport(member.id, String(b.key || ""));
    return r.ok ? json({ ok: true }) : json({ error: "ارسال فایل انجام نشد. دوباره امتحان کنید." }, 502);
  }
  return json({ error: "نامعتبر" }, 400);
}
