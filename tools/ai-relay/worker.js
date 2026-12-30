// رله برای Cloudflare Workers. سرور سایت (لیارا، ایران) به Gemini، Groq و تلگرام دسترسی مستقیم ندارد؛
// این Worker بیرون از ایران اجرا می‌شود و فقط مسیرهای ثابت زیر را (با رمز مشترک) به سرویس اصلی می‌رساند.
// کلید Gemini/Groq و توکن ربات روی خود Worker ذخیره نمی‌شود؛ فقط در هدر عبور می‌کند.
// متغیر لازم (Secret در Cloudflare): RELAY_TOKEN — همان مقدار AI_RELAY_TOKEN در لیارا.
// راه‌اندازی: tools/ai-relay/README.md

const ROUTES = [
  { service: "gemini", origin: "https://generativelanguage.googleapis.com", path: /^\/v1beta\/models\/[\w.\-]+:generateContent$/, keep: ["x-goog-api-key"] },
  { service: "groq", origin: "https://api.groq.com", path: /^\/openai\/v1\/chat\/completions$/, keep: ["authorization"] },
  // توکن ربات در هدر x-telegram-token می‌آید (نه در آدرس) تا در لاگ آدرس‌ها نماند؛ فقط همین متدها مجازند.
  {
    service: "telegram", origin: "https://api.telegram.org", keep: [],
    path: /^\/(getUpdates|getMe|sendMessage|sendDocument|editMessageText|answerCallbackQuery|deleteMessage|setMyCommands|setMyDescription|setMyShortDescription|setChatMenuButton)$/,
  },
];

export async function handle(request, env, doFetch = fetch) {
  if (!env.RELAY_TOKEN || request.headers.get("x-relay-token") !== env.RELAY_TOKEN) return new Response("forbidden", { status: 403 });
  if (request.method !== "POST") return new Response("method not allowed", { status: 405 });
  const url = new URL(request.url);
  const m = url.pathname.match(/^\/(gemini|groq|telegram)(\/.*)$/);
  const route = m && ROUTES.find((r) => r.service === m[1] && r.path.test(m[2]));
  if (!route) return new Response("not found", { status: 404 });
  let target = route.origin + m[2];
  let type = "application/json";
  if (route.service === "telegram") {
    const bot = request.headers.get("x-telegram-token") || "";
    if (!/^\d+:[\w-]{30,}$/.test(bot)) return new Response("bad bot token", { status: 400 });
    target = `${route.origin}/bot${bot}${m[2]}`;
    type = request.headers.get("content-type") || type; // ارسال فایل = multipart با boundary خودش
  }
  const headers = new Headers({ "content-type": type });
  for (const h of route.keep) if (request.headers.get(h)) headers.set(h, request.headers.get(h));
  const upstream = await doFetch(target, { method: "POST", headers, body: request.body });
  return new Response(upstream.body, { status: upstream.status, headers: { "content-type": upstream.headers.get("content-type") || "application/json" } });
}

export default { fetch: (request, env) => handle(request, env) };
