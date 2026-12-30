import { NextResponse } from "next/server";
import { commercialSession, isBrainAdmin } from "@/lib/brain2/access";
import { weeklyPdf, weeklyText } from "@/lib/bot/content";
import { sendNewsletter } from "@/lib/bot/handlers";
import { botStatus, broadcast } from "@/lib/bot/runner";
import { addLog, readState, setMember, update } from "@/lib/bot/store";

export const dynamic = "force-dynamic";
const json = (b, status = 200) => NextResponse.json(b, { status, headers: { "Cache-Control": "no-store" } });
const admin = (request) => { const s = commercialSession(request); return s && isBrainAdmin(s.username) ? s : null; };

export async function GET(request) {
  if (!admin(request)) return json({ error: "دسترسی ندارید." }, 403);
  const s = readState();
  const members = Object.values(s.members).sort((a, b) => (a.joined_at < b.joined_at ? 1 : -1));
  return json({ status: botStatus(), members, log: s.log, preview: weeklyText(), pdf_date: weeklyPdf()?.date || null, running: !!globalThis.__botManual });
}

export async function POST(request) {
  if (!admin(request)) return json({ error: "دسترسی ندارید." }, 403);
  const b = await request.json().catch(() => ({}));
  const m = b.id ? readState().members[String(b.id)] : null;
  if (b.action === "block" || b.action === "restore") {
    if (!m) return json({ error: "عضو پیدا نشد." }, 404);
    setMember(m.id, { status: b.action === "block" ? "blocked" : "active" });
    update((s) => addLog(s, "member", b.action === "block" ? `دسترسی ${m.name} بسته شد.` : `دسترسی ${m.name} باز شد.`));
    return json({ ok: true });
  }
  const st = botStatus();
  if (st.problem || !st.ok) return json({ error: st.problem || "ربات هنوز به تلگرام وصل نیست." }, 409);
  if (b.action === "test") {
    if (!m || m.status !== "active") return json({ error: "عضو پیدا نشد." }, 404);
    const r = await sendNewsletter(m.id);
    return r.ok ? json({ ok: true }) : json({ error: `ارسال نشد: ${r.error}` }, 502);
  }
  if (b.action === "send_all") {
    if (globalThis.__botManual) return json({ error: "یک ارسال در حال انجام است." }, 409);
    globalThis.__botManual = true;
    // شناسه‌ی دقیقه‌ای: دوبار زدن دکمه در همان دقیقه پیام تکراری نمی‌فرستد؛ نوبت خودکار شنبه جداست
    broadcast("weekly", `${new Date().toISOString().slice(0, 16)}`, (id) => sendNewsletter(id), { slot: "manual" }).catch((e) => console.error("[bot] manual", e?.message)).finally(() => { globalThis.__botManual = false; });
    return json({ ok: true });
  }
  return json({ error: "نامعتبر" }, 400);
}
