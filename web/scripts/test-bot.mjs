// تست ربات تلگرام و مینی‌اپ (بدون شبکه):  node --import ./scripts/alias-loader.mjs scripts/test-bot.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bot-"));
const TOKEN = `123456:${"a".repeat(35)}`;
const PASS = "test-pass";
Object.assign(process.env, { BOT_STATE_DIR: tmp, TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_JOIN_PASSWORD: PASS, AI_RELAY_URL: "https://relay.example", AI_RELAY_TOKEN: "relay-secret", SESSION_SECRET: "x" });

const S = await import("../lib/bot/store.js");
const C = await import("../lib/bot/content.js");
const H = await import("../lib/bot/handlers.js");
const W = await import("../lib/bot/webapp.js");
const R = await import("../lib/bot/runner.js");
const T = await import("../lib/bot/telegram.js");
const { handle } = await import("../../tools/ai-relay/worker.js");

// ---------------- تلگرام ساختگی
let out = [];
const ok = (x) => { out.push(x); return { ok: true, result: {} }; };
const api = {
  call: async (method, p) => ok({ method, ...p }),
  sendMessage: async (chat_id, text, extra = {}) => { assert.ok(text.length <= 4096); return ok({ method: "sendMessage", chat_id, text, ...extra }); },
  sendDocument: async (chat_id, f) => ok({ method: "sendDocument", chat_id, ...f }),
};
const user = (id) => ({ id, first_name: "همکار", last_name: String(id), is_bot: false });
let mid = 0;
const say = async (id, text, type = "private") => { out = []; await H.handleUpdate({ message: { message_id: ++mid, chat: { id, type }, from: user(id), text } }, api); return out; };
const tap = async (id, data) => { out = []; await H.handleUpdate({ callback_query: { id: "q", from: user(id), data, message: { message_id: 1, chat: { id, type: "private" } } } }, api); return out; };

// ---------------- عضویت با رمز
assert.match((await say(1, "/start"))[0].text, /رمز عضویت/);
assert.match((await say(1, "/prices"))[0].text, /رمز عضویت/, "بدون عضویت هیچ گزارشی نمی‌آید");
assert.match((await tap(1, "prices"))[0].text, /ابتدا باید عضو/);
assert.equal(out.length, 1);
assert.match((await say(1, "غلط"))[0].text, /درست نیست/);
let r = await say(1, ` ${PASS} `);
assert.equal(r[0].method, "deleteMessage", "پیام رمز از گفت‌وگو پاک می‌شود");
assert.match(r[1].text, /عضویت شما انجام شد/);
assert.ok(r.at(-1).reply_markup.inline_keyboard[0][0].web_app.url.endsWith("/bot-app"));
assert.ok(S.activeMember(1).weekly && !S.activeMember(1).daily);
for (let i = 0; i < 4; i++) assert.match((await say(2, "x"))[0].text, /درست نیست/);
assert.match((await say(2, "x"))[0].text, /بسته است/);
r = await say(2, PASS);
assert.ok(r.some((x) => /بسته است/.test(x.text || "")) && !S.activeMember(2), "در زمان قفل، رمز درست هم کار نمی‌کند");
assert.equal(S.tryJoin(user(2), PASS, new Date(Date.now() + S.LOCK_MS + 1000)), "joined");
assert.equal((await say(3, "/start", "group")).length, 0, "در گروه ساکت است");
S.setMember(2, { status: "blocked" });
r = await say(2, PASS);
assert.ok(r.some((x) => /دسترسی شما بسته/.test(x.text || "")) && !S.activeMember(2), "عضو حذف‌شده با همان رمز برنمی‌گردد");
const saved = process.env.TELEGRAM_JOIN_PASSWORD;
process.env.TELEGRAM_JOIN_PASSWORD = "";
assert.equal(S.passwordOk(""), false, "رمز تنظیم‌نشده یعنی هیچ‌کس وارد نمی‌شود");
process.env.TELEGRAM_JOIN_PASSWORD = saved;

// ---------------- همه‌ی صفحه‌ها و دکمه‌ها
const m = S.activeMember(1);
const seen = new Set();
const queue = ["menu"];
while (queue.length) {
  const d = queue.pop();
  if (seen.has(d) || d.startsWith("r:") || d.startsWith("t:") || d === "newsletter") continue;
  seen.add(d);
  const i = d.indexOf(":");
  const s = H.screen(i < 0 ? d : d.slice(0, i), i < 0 ? null : d.slice(i + 1), m);
  assert.ok(s?.text && s.text.length <= 4000, `${d}: ${s?.text?.length}`);
  assert.ok(!/undefined|NaN|\[object|null/.test(s.text), d);
  const tags = (s.text.match(/<\/?[a-z]+>/g) || []);
  assert.equal(tags.filter((t) => !t.startsWith("</")).length, tags.filter((t) => t.startsWith("</")).length, `تگ باز: ${d}`);
  for (const b of s.rows.flat()) { if (b.callback_data) { assert.ok(Buffer.byteLength(b.callback_data) <= 64, b.callback_data); queue.push(b.callback_data); } }
}
assert.ok(seen.size > 25, String(seen.size));
assert.match((await say(1, "عراق"))[0].text, /واردات سالانه/);
r = (await say(1, "افغانستان"))[0].text;
assert.match(r, /۸٬۱۰۵/, "عدد ثبت‌شده با سالش");
assert.match(r, /برآورد/);
assert.match((await say(1, "ناکجا"))[0].text, /پیدا نشد/);
await tap(1, "t:daily");
assert.ok(S.activeMember(1).daily);
await tap(1, "t:status");
assert.equal(S.activeMember(1).status, "active", "فقط دو کلید خبرنامه قابل تغییر است");

// ---------------- گزارش‌ها
for (const x of C.reports()) { const f = C.reportFile(x.key); assert.ok(f?.buffer.length > 1000, x.title); if (f.type === "text/html") assert.ok(!/src="\/report-/.test(f.buffer.toString()), `تصویر جاسازی نشده: ${x.title}`); }
assert.equal(C.reportFile("../../etc"), null);
r = await tap(1, `r:${C.reports()[0].key}`);
assert.equal(r.at(-1).method, "sendDocument");

// ---------------- خبرنامه: متن، تکراری نفرستادن، خطا
assert.match(C.weeklyText(), /خبرنامه‌ی هفتگی/);
S.update((s) => { s.members[4] = { id: 4, name: "بسته", status: "active", weekly: true, daily: false }; s.members[5] = { id: 5, name: "بدون خبرنامه", status: "active", weekly: false }; });
const got = [];
const send = async (id) => { got.push(id); return id === 4 ? { ok: false, code: 403 } : { ok: true }; };
let run = await R.broadcast("weekly", "w1", send, { gapMs: 0 });
assert.deepEqual(got, [1, 4]);
assert.ok(run.finished && S.readState().members[4].reachable === false);
await R.broadcast("weekly", "w1", send, { gapMs: 0 });
assert.equal(got.length, 2, "همان نوبت دوباره فرستاده نمی‌شود");
await R.broadcast("weekly", "m1", send, { gapMs: 0, slot: "manual" });
assert.equal(S.readState().runs.weekly.id, "w1", "ارسال دستی نوبت خودکار را عوض نمی‌کند");
assert.equal(await R.tick(new Date("2027-01-02T04:00:00Z"), api), null, "شنبه ۷:۳۰ تهران: هنوز نه");
out = [];
await R.tick(new Date("2027-01-02T05:40:00Z"), api); // شنبه ۹:۱۰ تهران
assert.ok(out.some((x) => /خبرنامه‌ی هفتگی/.test(x.text || "")) && out.every((x) => x.chat_id !== 2 && x.chat_id !== 5));
const n1 = out.length;
await R.tick(new Date("2027-01-02T06:40:00Z"), api);
assert.equal(out.length, n1);
// خبر روزانه: تازه‌ترین روز داده؛ بار دوم تکرار نمی‌شود
const last = C.news({ days: 400 }).filter((n) => n.impact !== "neutral").map((n) => n.date).sort().at(-1);
let day = new Date(`${last}T06:00:00Z`);
if (day.getUTCDay() === 6) day = new Date(day.getTime() + 86400000);
out = [];
await R.tick(day, api);
assert.ok(out.length === 1 && out[0].chat_id === 1 && /خبر مهم امروز/.test(out[0].text));
await R.tick(day, api);
assert.equal(out.length, 1);

// ---------------- ورود مینی‌اپ
const sign = (o, token = TOKEN) => {
  const p = new URLSearchParams(o);
  const str = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  p.set("hash", crypto.createHmac("sha256", crypto.createHmac("sha256", "WebAppData").update(token).digest()).update(str).digest("hex"));
  return p.toString();
};
const now = Math.floor(Date.now() / 1000);
const good = sign({ auth_date: String(now), user: JSON.stringify({ id: 1 }), query_id: "q" });
assert.equal(W.verifyInitData(good).id, 1);
assert.equal(W.verifyInitData(good.replace("%3A1%7D", "%3A5%7D")), null, "دستکاری کاربر");
assert.equal(W.verifyInitData(sign({ auth_date: String(now), user: '{"id":1}' }, `9:${"b".repeat(35)}`)), null);
assert.equal(W.verifyInitData(sign({ auth_date: String(now - 90000), user: '{"id":1}' })), null, "امضای کهنه");
assert.equal(W.verifyInitData(""), null);
const reqOf = (id) => ({ headers: new Headers({ "x-tg-init-data": sign({ auth_date: String(now), user: JSON.stringify({ id }) }) }) });
assert.equal(W.memberFromRequest(reqOf(1)).member.id, 1);
assert.equal(W.memberFromRequest(reqOf(2)).status, 403);
assert.equal(W.memberFromRequest(reqOf(99)).status, 403);

// ---------------- رله
const calls = [];
const relay = (p, h = {}, method = "POST") => handle(new Request(`https://relay.example${p}`, { method, headers: { "x-relay-token": "s", "x-telegram-token": TOKEN, ...h }, body: method === "POST" ? "{}" : undefined }), { RELAY_TOKEN: "s" }, async (u, i) => { calls.push([u, i]); return new Response('{"ok":true}', { status: 200 }); });
assert.equal((await relay("/telegram/sendMessage", { "content-type": "multipart/form-data; boundary=z" })).status, 200);
assert.equal(calls[0][0], `https://api.telegram.org/bot${TOKEN}/sendMessage`);
assert.match(calls[0][1].headers.get("content-type"), /boundary=z/);
assert.equal((await relay("/telegram/logOut")).status, 404);
assert.equal((await relay("/telegram/sendMessage", { "x-telegram-token": "../x" })).status, 400);
assert.equal((await relay("/telegram/sendMessage", { "x-relay-token": "bad" })).status, 403);
// کلاینت: از رله، با توکن در هدر؛ توکن در خطا نمی‌ماند
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, i) => { assert.equal(u, "https://relay.example/telegram/getMe"); assert.equal(i.headers["x-telegram-token"], TOKEN); return new Response(JSON.stringify({ ok: false, error_code: 401, description: `bad ${TOKEN}` }), { status: 401 }); };
const e = await T.call("getMe");
assert.ok(!e.ok && e.code === 401 && !e.error.includes(TOKEN));
globalThis.fetch = realFetch;

assert.match(R.botProblem(), /خاموش/);
fs.writeFileSync(path.join(tmp, "state.json"), "{خراب");
assert.throws(() => S.readState(), "فایل خراب نباید بی‌صدا فهرست اعضا را خالی کند");
fs.rmSync(tmp, { recursive: true, force: true });
console.log("✓ ربات تلگرام و مینی‌اپ");
