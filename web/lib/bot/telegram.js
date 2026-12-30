import { ProxyAgent, fetch as undiciFetch, FormData as UndiciFormData } from "undici";
import { resolveProxyUrl } from "../groqFetch";

// اتصال به Bot API تلگرام. روی لیارا (ایران) از رله‌ی Cloudflare (AI_RELAY_URL، مسیر /telegram) می‌رود؛ محلی از HTTPS_PROXY.
// توکن هرگز در پیام خطا یا لاگ نمی‌آید.

export const botToken = () => String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
const redact = (s) => (botToken() ? String(s).split(botToken()).join("***") : String(s));

function target(method) {
  const relay = String(process.env.AI_RELAY_URL || "").trim().replace(/\/+$/, "");
  if (relay) return { url: `${relay}/telegram/${method}`, headers: { "x-relay-token": process.env.AI_RELAY_TOKEN || "", "x-telegram-token": botToken() }, proxy: null };
  return { url: `https://api.telegram.org/bot${botToken()}/${method}`, headers: {}, proxy: resolveProxyUrl() };
}

async function post(method, body, headers, timeoutMs) {
  const t = target(method);
  const make = typeof body === "function" ? body : () => body;
  const signal = AbortSignal.timeout(timeoutMs);
  let res;
  try {
    res = t.proxy
      ? await undiciFetch(t.url, { method: "POST", headers: { ...t.headers, ...headers }, body: make(UndiciFormData), signal, dispatcher: new ProxyAgent(t.proxy) })
      : await fetch(t.url, { method: "POST", headers: { ...t.headers, ...headers }, body: make(FormData), signal });
  } catch (e) {
    return { ok: false, code: 0, error: redact(e?.cause?.code || e?.name || e?.message || e) };
  }
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  if (data?.ok) return { ok: true, result: data.result };
  return { ok: false, code: data?.error_code || res.status, retryAfter: data?.parameters?.retry_after || 0, error: redact(data?.description || `HTTP ${res.status}: ${text.slice(0, 120)}`) };
}

/** یک متد ساده‌ی Bot API. همیشه {ok, result} یا {ok:false, code, error}؛ استثنا نمی‌اندازد. */
export const call = (method, params = {}, timeoutMs = 20000) => post(method, JSON.stringify(params), { "content-type": "application/json" }, timeoutMs);

export const sendMessage = (chatId, text, extra = {}) => call("sendMessage", { chat_id: chatId, text, parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...extra });

export function sendDocument(chatId, { buffer, filename, caption = "", type = "application/octet-stream" }, extra = {}) {
  return post("sendDocument", (FD) => {
    const f = new FD();
    f.set("chat_id", String(chatId));
    if (caption) { f.set("caption", caption.slice(0, 1024)); f.set("parse_mode", "HTML"); }
    if (extra.reply_markup) f.set("reply_markup", JSON.stringify(extra.reply_markup));
    f.set("document", new Blob([buffer], { type }), filename);
    return f;
  }, {}, 90000);
}
