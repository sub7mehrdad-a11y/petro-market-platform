import { getDiskStatus, tehranNow } from "../outreachAuto";
import * as C from "./content";
import { appBtn, appUrl, COMMANDS, handleUpdate, sendNewsletter } from "./handlers";
import { addLog, readState, subscribers, update } from "./store";
import * as T from "./telegram";

// ربات تلگرام: گرفتن پیام‌ها (long polling از راه رله؛ نیازی به باز بودن سرور به روی تلگرام نیست) + زمان‌بند خبرنامه.
// فقط با TELEGRAM_BOT_ENABLED=true روشن می‌شود، پس اجرای محلی با سرور تداخل نمی‌کند.
export const SEND_HOUR = 9;
const LAST_HOUR = 20; // بعد از این ساعت خبرنامه‌ی عقب‌مانده فرستاده نمی‌شود
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const live = () => (globalThis.__botLive ??= { started: false, ok: false, at: null, error: null, username: null });

/** دلیل خاموش بودن یا null. */
export function botProblem() {
  if (process.env.TELEGRAM_BOT_ENABLED !== "true") return "ربات خاموش است (TELEGRAM_BOT_ENABLED).";
  if (!T.botToken()) return "توکن ربات تنظیم نشده (TELEGRAM_BOT_TOKEN).";
  if (!String(process.env.TELEGRAM_JOIN_PASSWORD || "").trim()) return "رمز عضویت تنظیم نشده (TELEGRAM_JOIN_PASSWORD).";
  const d = getDiskStatus();
  return d.ok ? null : d.text;
}
export const botStatus = () => ({ problem: botProblem(), ...live() });

/** ارسال به فهرست گیرنده‌ها؛ هر گیرنده بعد از ارسال ثبت می‌شود تا با راه‌اندازی دوباره‌ی سرور پیام تکراری نگیرد. */
export async function broadcast(kind, runId, send, { gapMs = 60, slot = kind } = {}) {
  const start = update((s) => (s.runs[slot]?.id === runId ? s.runs[slot] : (s.runs[slot] = { id: runId, done: [], failed: {}, finished: false })));
  if (start.finished) return start;
  for (const m of subscribers(kind)) {
    if (start.done.includes(m.id) || (start.failed[m.id] || 0) >= 3) continue;
    let r = await send(m.id);
    if (!r.ok && r.code === 429) { await sleep(Math.min(r.retryAfter || 5, 60) * 1000); r = await send(m.id); }
    update((s) => {
      const run = s.runs[slot];
      if (r.ok) run.done.push(m.id);
      else run.failed[m.id] = r.code === 403 ? 3 : (run.failed[m.id] || 0) + 1;
      if (r.code === 403 && s.members[m.id]) s.members[m.id].reachable = false; // ربات را بسته است
    });
    await sleep(gapMs);
  }
  return update((s) => {
    const run = s.runs[slot];
    run.finished = subscribers(kind).every((m) => run.done.includes(m.id) || (run.failed[m.id] || 0) >= 3);
    if (run.finished) addLog(s, "send", `${{ weekly: "خبرنامه‌ی هفتگی", daily: "خبر روزانه", manual: "ارسال فوری خبرنامه" }[slot]}: ${run.done.length} نفر گرفتند${Object.keys(run.failed).length ? `، ${Object.keys(run.failed).length} نفر نگرفتند` : ""}.`);
    return run;
  });
}

export async function tick(now = new Date(), api = T) {
  const t = tehranNow(now);
  if (t.hour < SEND_HOUR || t.hour >= LAST_HOUR) return null;
  if (t.weekday === "Saturday") return broadcast("weekly", t.date, (id) => sendNewsletter(id, api));
  const s = readState();
  let run = s.runs.daily;
  if (run?.id === t.date && run.finished) return run;
  // خبرهای روز یک بار انتخاب و ثبت می‌شود تا اجرای نیمه‌کاره با همان خبرها ادامه پیدا کند
  const keys = run?.id === t.date && run.keys ? run.keys : C.dailyItems(s.sent_news, now).map(C.newsKey);
  if (!keys.length || !subscribers("daily").length) return null;
  const items = C.news({ days: 3, now }).filter((n) => keys.includes(C.newsKey(n)));
  if (!items.length) return null;
  update((x) => {
    if (x.runs.daily?.id !== t.date) x.runs.daily = { id: t.date, done: [], failed: {}, finished: false };
    x.runs.daily.keys = keys;
    x.sent_news = [...new Set([...keys, ...x.sent_news])].slice(0, 300);
  });
  const text = C.dailyText(items, now).slice(0, 4000);
  run = await broadcast("daily", t.date, (id) => api.sendMessage(id, text, { reply_markup: { inline_keyboard: [[appBtn("📱 همه‌ی خبرها", "news")]] } }));
  return run;
}

async function setup() {
  await T.call("setMyCommands", { commands: COMMANDS });
  await T.call("setMyDescription", { description: "گزارش بازار جوش شیرین برای همکاران سپهران شیمی: قیمت‌ها، اخبار، کشورها، رقبا و خبرنامه‌ی هفتگی. برای شروع رمز عضویت لازم است." });
  await T.call("setMyShortDescription", { short_description: "گزارش بازار جوش شیرین — ویژه‌ی همکاران سپهران شیمی" });
}

async function poll() {
  const st = live();
  let wait = 0;
  for (;;) {
    if (wait) await sleep(wait);
    try {
      if (!st.username) {
        const me = await T.call("getMe");
        if (!me.ok) throw Object.assign(new Error(me.error), { code: me.code });
        st.username = me.result.username;
        await setup();
      }
      const r = await T.call("getUpdates", { offset: readState().offset, timeout: 25, allowed_updates: ["message", "callback_query", "my_chat_member"] }, 45000);
      if (!r.ok) throw Object.assign(new Error(r.error), { code: r.code });
      Object.assign(st, { ok: true, at: new Date().toISOString(), error: null });
      wait = 0;
      for (const u of r.result) {
        update((s) => { s.offset = u.update_id + 1; }); // پیش از پاسخ: یک پیام خراب ربات را در حلقه گیر نمی‌اندازد
        try { await handleUpdate(u); } catch (e) { console.error("[bot] update", e?.message); }
      }
    } catch (e) {
      Object.assign(st, { ok: false, error: String(e?.message || e).slice(0, 200) });
      // ۴۰۹ = نسخه‌ی قبلی سایت هنگام انتشار هنوز روشن است
      wait = e?.code === 409 ? 15000 : Math.min((wait || 2500) * 2, 60000);
    }
  }
}

export function startBot() {
  const st = live();
  if (st.started) return;
  const problem = botProblem();
  if (problem) { console.log(`[bot] ${problem}`); return; }
  st.started = true;
  let busy = false;
  poll();
  setInterval(async () => {
    if (busy || !live().ok) return;
    busy = true;
    try { await tick(); } catch (e) { console.error("[bot] tick", e?.message); } finally { busy = false; }
  }, 60 * 1000);
  console.log(`[bot] شروع شد؛ برنامه: ${appUrl()}`);
}
