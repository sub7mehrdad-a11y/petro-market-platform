import * as C from "./content";
import { activeMember, passwordOk, readState, setMember, tryJoin, update, MAX_TRIES } from "./store";
import * as T from "./telegram";

export const siteUrl = () => String(process.env.SITE_URL || "https://peropars-rd.ir").replace(/\/+$/, "");
export const appUrl = (view = "") => `${siteUrl()}/bot-app${view ? `?v=${view}` : ""}`;
const btn = (text, data) => ({ text, callback_data: data });
export const appBtn = (text, view) => ({ text, web_app: { url: appUrl(view) } });
const kb = (rows) => ({ reply_markup: { inline_keyboard: rows } });
const BACK = [btn("🔙 منوی اصلی", "menu")];
const PAGE = 8;

export const COMMANDS = [
  { command: "menu", description: "منوی اصلی" },
  { command: "prices", description: "آخرین قیمت‌ها" },
  { command: "news", description: "اخبار مهم هفته" },
  { command: "countries", description: "پروفایل کشورها" },
  { command: "competitors", description: "رقبا" },
  { command: "reports", description: "گزارش‌های تحلیلی" },
  { command: "newsletter", description: "خبرنامه‌ی این هفته" },
  { command: "settings", description: "تنظیم خبرنامه" },
];

const chunk = (a, n) => a.reduce((r, x, i) => (i % n ? r[r.length - 1].push(x) : r.push([x]), r), []);

// هر صفحه: {text, rows}
export function screen(name, arg, member) {
  switch (name) {
    case "menu": return { text: `سلام ${C.esc(member.name)} 👋\n\n<b>ربات گزارش بازار سپهران شیمی</b>\nگزارش موردنظر را انتخاب کنید یا نام یک کشور را بنویسید.`, rows: [
      [appBtn("📱 باز کردن برنامه")], [btn("💲 قیمت‌ها", "prices"), btn("📰 اخبار هفته", "news")], [btn("🌍 کشورها", "countries"), btn("🏭 رقبا", "competitors")],
      [btn("📄 گزارش‌ها", "reports:0"), btn("🗞 خبرنامه", "newsletter")], [btn("⚙️ تنظیمات", "settings")]] };
    case "prices": return { text: C.pricesText(), rows: [[appBtn("📱 مشاهده در برنامه", "prices")], BACK] };
    case "news": return { text: C.newsText(), rows: [[appBtn("📱 متن کامل خبرها", "news")], BACK] };
    case "countries": return { text: "🌍 <b>کشورها</b> به ترتیب اولویت صادرات", rows: [...chunk(C.markets().slice(0, 24).map((m) => btn(m.country, `c:${m.country}`)), 3), BACK] };
    case "c": {
      const text = C.countryText(arg);
      if (!text) return null;
      return { text, rows: [...C.reports().filter((r) => r.country === arg).slice(0, 5).map((r) => [btn(`📄 ${r.title}`.slice(0, 60), `r:${r.key}`)]), [btn("🌍 همه‌ی کشورها", "countries"), ...BACK]] };
    }
    case "competitors": return { text: "🏭 <b>رقبای اصلی</b>", rows: [...chunk(C.competitors().map((c) => btn(c.name, `k:${c.id}`)), 3), BACK] };
    case "k": {
      const text = C.competitorText(arg);
      return text && { text, rows: [[btn("🏭 همه‌ی رقبا", "competitors"), ...BACK]] };
    }
    case "reports": {
      const all = C.reports();
      const last = Math.max(0, Math.ceil(all.length / PAGE) - 1);
      const p = Math.min(Math.max(Number(arg) || 0, 0), last);
      return { text: `📄 <b>گزارش‌های تحلیلی</b> (صفحه‌ی ${C.faNum(p + 1)} از ${C.faNum(last + 1)})\nروی هر گزارش بزنید تا فایلش فرستاده شود.`, rows: [
        ...all.slice(p * PAGE, p * PAGE + PAGE).map((r) => [btn(`${r.country} — ${r.title}`.slice(0, 60), `r:${r.key}`)]),
        [p > 0 && btn("▶️ قبلی", `reports:${p - 1}`), p < last && btn("بعدی ◀️", `reports:${p + 1}`)].filter(Boolean), BACK].filter((r) => r.length) };
    }
    case "settings": return { text: "⚙️ <b>تنظیمات خبرنامه</b>\n\nهر مورد را بزنید تا روشن یا خاموش شود.", rows: [
      [btn(`${member.weekly ? "✅" : "⬜️"} خبرنامه‌ی هفتگی (شنبه‌ها ساعت ۹)`, "t:weekly")], [btn(`${member.daily ? "✅" : "⬜️"} خبر مهم روزانه`, "t:daily")], BACK] };
    default: return null;
  }
}

export async function sendNewsletter(chatId, api = T) {
  const r = await api.sendMessage(chatId, C.weeklyText(), kb([[appBtn("📱 متن کامل در برنامه", "home")], [btn("⚙️ تنظیم خبرنامه", "settings")]]));
  const pdf = r.ok && C.weeklyPdf();
  if (pdf) await api.sendDocument(chatId, pdf);
  return r;
}

export async function sendReport(chatId, key, api = T) {
  const f = C.reportFile(key);
  if (!f) return { ok: false, error: "فایل این گزارش پیدا نشد." };
  return api.sendDocument(chatId, { ...f, caption: `📄 <b>${C.esc(f.title)}</b>` });
}

const ASK = "🔒 این ربات مخصوص همکاران سپهران شیمی است.\n\nلطفاً <b>رمز عضویت</b> را بنویسید.";
const NORM = (s) => String(s || "").replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\u200c\s]+/g, " ").trim();

async function onMessage(msg, api) {
  if (msg.chat?.type !== "private" || !msg.from || msg.from.is_bot) return; // در گروه‌ها ساکت است
  const id = msg.chat.id;
  const text = String(msg.text || "").trim();
  const member = activeMember(id);
  if (!member) {
    if (!text || text.startsWith("/")) {
      const blocked = readState().members[String(id)]?.status === "blocked";
      return api.sendMessage(id, blocked ? "دسترسی شما بسته شده است. با مدیر پلتفرم تماس بگیرید." : ASK);
    }
    const right = passwordOk(text);
    const r = tryJoin(msg.from, text);
    if (right) await api.call("deleteMessage", { chat_id: id, message_id: msg.message_id }); // رمز در گفت‌وگو نماند
    if (r === "joined") {
      await api.sendMessage(id, "✅ عضویت شما انجام شد.\n\nخبرنامه‌ی هفتگی هر شنبه ساعت ۹ برایتان می‌آید. خبر مهم روزانه را هم می‌توانید از «تنظیمات» روشن کنید.");
      await api.call("setChatMenuButton", { chat_id: id, menu_button: { type: "web_app", text: "برنامه", web_app: { url: appUrl() } } });
      return show(id, "menu", null, activeMember(id), api);
    }
    const out = { wrong: `❌ رمز درست نیست. دوباره بنویسید.\nبعد از ${C.faNum(MAX_TRIES)} بار اشتباه، یک ساعت قفل می‌شود.`, locked: "⛔️ به‌خاطر رمزهای اشتباه، ورود یک ساعت بسته است.", blocked: "دسترسی شما بسته شده است. با مدیر پلتفرم تماس بگیرید." };
    return api.sendMessage(id, out[r]);
  }
  setMember(id, { last_seen: new Date().toISOString(), reachable: true });
  const cmd = /^\/(\w+)/.exec(text)?.[1];
  if (cmd === "newsletter") return sendNewsletter(id, api);
  if (cmd) return show(id, COMMANDS.some((c) => c.command === cmd) ? cmd : "menu", null, member, api);
  const q = NORM(text);
  const hit = C.markets().find((m) => NORM(m.country) === q)?.country || (C.countryView(q) ? q : null);
  if (hit) return show(id, "c", hit, member, api);
  return api.sendMessage(id, "نام کشور پیدا نشد. از منو انتخاب کنید یا نام کشور را به فارسی بنویسید.", kb([BACK]));
}

async function show(id, name, arg, member, api, messageId = null) {
  const s = screen(name, arg, member);
  if (!s) return null;
  const text = s.text.slice(0, 4000);
  if (messageId) {
    const r = await api.call("editMessageText", { chat_id: id, message_id: messageId, text, parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...kb(s.rows) });
    if (r.ok || /not modified/.test(r.error || "")) return r;
  }
  return api.sendMessage(id, text, kb(s.rows));
}

async function onCallback(q, api) {
  const id = q.message?.chat?.id;
  const member = q.message?.chat?.type === "private" ? activeMember(q.from.id) : null;
  if (!member) return api.call("answerCallbackQuery", { callback_query_id: q.id, text: "ابتدا باید عضو شوید. /start را بزنید.", show_alert: true });
  const i = String(q.data || "").indexOf(":");
  const [name, arg] = i < 0 ? [q.data, null] : [q.data.slice(0, i), q.data.slice(i + 1)];
  await api.call("answerCallbackQuery", { callback_query_id: q.id, ...(name === "r" ? { text: "در حال ارسال فایل…" } : {}) });
  setMember(q.from.id, { last_seen: new Date().toISOString(), reachable: true });
  if (name === "t" && ["weekly", "daily"].includes(arg)) return show(id, "settings", null, setMember(q.from.id, { [arg]: !member[arg] }), api, q.message.message_id);
  if (name === "newsletter") return sendNewsletter(id, api);
  if (name === "r") {
    const r = await sendReport(id, arg, api);
    return r.ok ? r : api.sendMessage(id, "ارسال فایل انجام نشد. چند دقیقه‌ی دیگر دوباره امتحان کنید.");
  }
  return show(id, name, arg, member, api, q.message.message_id);
}

/** یک رویداد تلگرام. api برای آزمون قابل تزریق است. */
export async function handleUpdate(u, api = T) {
  if (u.message) return onMessage(u.message, api);
  if (u.callback_query) return onCallback(u.callback_query, api);
  if (u.my_chat_member && ["kicked", "left"].includes(u.my_chat_member.new_chat_member?.status)) return update((s) => { const m = s.members[String(u.my_chat_member.chat.id)]; if (m) m.reachable = false; });
  return null;
}
