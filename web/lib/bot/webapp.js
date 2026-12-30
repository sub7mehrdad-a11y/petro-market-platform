import crypto from "crypto";
import { botToken } from "./telegram";
import { activeMember } from "./store";

// ورود مینی‌اپ: تلگرام مشخصات کاربر را با توکن ربات امضا می‌کند (initData)؛ همین امضا + عضو فعال بودن، تنها راه دیدن داده است.
const MAX_AGE_SEC = 24 * 60 * 60;

/** کاربر تلگرامِ امضاشده یا null. */
export function verifyInitData(initData, token = botToken(), now = Date.now()) {
  if (!initData || !token) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get("hash") || "";
  p.delete("hash");
  const check = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  const want = crypto.createHmac("sha256", secret).update(check).digest();
  const got = Buffer.from(hash, "hex");
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  const age = now / 1000 - Number(p.get("auth_date"));
  if (!(age >= -300 && age <= MAX_AGE_SEC)) return null;
  try { return JSON.parse(p.get("user")); } catch { return null; }
}

/** {member} یا {error, status} */
export function memberFromRequest(request) {
  const user = verifyInitData(request.headers.get("x-tg-init-data"));
  if (!user?.id) return { status: 401, error: "این صفحه فقط از داخل ربات تلگرام باز می‌شود. ربات را ببندید و دوباره باز کنید." };
  const member = activeMember(user.id);
  return member ? { member } : { status: 403, error: "شما عضو ربات نیستید. در گفت‌وگوی ربات /start را بزنید و رمز را وارد کنید." };
}
