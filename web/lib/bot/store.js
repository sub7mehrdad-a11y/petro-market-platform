import crypto from "crypto";
import fs from "fs";
import path from "path";
import { getOutreachSentStatePath } from "../data";

// اعضا و وضعیت ربات فقط روی دیسک سرور (OUTREACH_STATE_DIR/telegram-bot) می‌ماند؛ هرگز در گیت (مخزن عمومی است).
const file = () => path.join(process.env.BOT_STATE_DIR || path.join(path.dirname(getOutreachSentStatePath()), "telegram-bot"), "state.json");
const EMPTY = { offset: 0, members: {}, attempts: {}, runs: {}, sent_news: [], log: [] };

export const MAX_TRIES = 5;
export const LOCK_MS = 60 * 60 * 1000;

export function readState() {
  let raw;
  try { raw = fs.readFileSync(file(), "utf-8"); } catch (e) {
    if (e.code === "ENOENT") return structuredClone(EMPTY);
    throw e;
  }
  return { ...structuredClone(EMPTY), ...JSON.parse(raw) }; // فایل خراب = خطا، نه پاک‌شدن بی‌صدای اعضا
}

/** خواندن، تغییر و نوشتن اتمی. fn همگام است، پس دو تغییر در یک پردازه تداخل ندارند. */
export function update(fn) {
  const s = readState();
  const out = fn(s);
  const f = file();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s, null, 1), "utf-8");
  fs.renameSync(tmp, f);
  return out;
}

export const addLog = (s, kind, text, now = new Date()) => { s.log = [{ at: now.toISOString(), kind, text }, ...s.log].slice(0, 100); };

/** عضو فعال یا null (عضو مسدود هم null است). */
export function activeMember(id) {
  const m = readState().members[String(id)];
  return m && m.status === "active" ? m : null;
}

const digest = (s) => crypto.createHash("sha256").update(String(s)).digest();
export function passwordOk(text) {
  const want = String(process.env.TELEGRAM_JOIN_PASSWORD || "").trim();
  return !!want && crypto.timingSafeEqual(digest(String(text || "").trim()), digest(want));
}

/** تلاش برای عضویت با رمز: "joined" | "wrong" | "locked" | "blocked". */
export function tryJoin(user, text, now = new Date()) {
  const id = String(user.id);
  return update((s) => {
    if (s.members[id]?.status === "blocked") return "blocked";
    const a = s.attempts[id] || { n: 0, until: 0 };
    if (a.until > now.getTime()) return "locked";
    if (!passwordOk(text)) {
      const n = (a.until ? 0 : a.n) + 1;
      s.attempts[id] = n >= MAX_TRIES ? { n, until: now.getTime() + LOCK_MS } : { n, until: 0 };
      if (n >= MAX_TRIES) addLog(s, "warn", `${MAX_TRIES} رمز اشتباه از ${nameOf(user)}؛ یک ساعت قفل شد.`, now);
      return n >= MAX_TRIES ? "locked" : "wrong";
    }
    delete s.attempts[id];
    s.members[id] = { weekly: true, daily: false, ...s.members[id], id: user.id, name: nameOf(user), username: user.username || null, status: "active", joined_at: now.toISOString(), last_seen: now.toISOString(), reachable: true };
    addLog(s, "join", `${nameOf(user)} عضو شد.`, now);
    return "joined";
  });
}

export const nameOf = (u) => [u?.first_name, u?.last_name].filter(Boolean).join(" ").slice(0, 80) || u?.username || String(u?.id || "—");

export const setMember = (id, patch) => update((s) => {
  const m = s.members[String(id)];
  if (!m) return null;
  Object.assign(m, patch);
  return m;
});

/** عضوهایی که این خبرنامه را می‌خواهند: kind = weekly | daily */
export const subscribers = (kind) => Object.values(readState().members).filter((m) => m.status === "active" && m[kind]);
