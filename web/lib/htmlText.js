// متن ساده از HTML گزارش‌ها (بدون وابستگی): اسکریپت/استایل/نمودار حذف، هر بلوک یک خط، سلول‌های جدول با « | ».
const ENT = { nbsp: " ", zwnj: "\u200c", amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", ndash: "–", mdash: "—" };

export function htmlToText(html) {
  return String(html || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|svg|head|noscript)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/t[dh]>\s*(?=<t[dh])/gi, " | ")
    .replace(/<br\s*\/?>|<\/(p|li|h[1-6]|tr|div|section|figcaption|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#?\w+);/g, (m, k) => ENT[k] ?? (/^#\d+$/.test(k) ? String.fromCodePoint(Number(k.slice(1))) : " "))
    .replace(/[ \t\r\u00a0]+/g, " ")
    .replace(/ ?\n[ \n]*/g, "\n")
    .trim();
}
