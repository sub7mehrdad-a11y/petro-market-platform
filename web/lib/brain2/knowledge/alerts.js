import { loadIndex } from "../memory";
import { currentRows } from "../store";
import { getDomain } from "../domain/index";
import { queueView, syncQueue } from "./queue";

// چرخه‌ی هشدار ناهمخوانی: هشدارهای دامنه (داده یا گزارش تازه در برابر دانسته‌های قبلی) به صف بازبینی می‌روند. وضعیت و اعتماد ادعاها عوض
// نمی‌شود؛ اگر ناهمخوانی برطرف شود هشدار خودش بسته می‌شود و اگر مدیر «بررسی شد» بزند، تا وقتی عدد عوض نشده برنمی‌گردد.
export function runAlertCycle({ now = new Date() } = {}) {
  const detect = getDomain().alerts;
  if (!detect) return { found: 0, queue: { new: 0, reopened: 0, unchanged: 0, converged: 0 } };
  const idx = loadIndex();
  const items = detect({ claimRows: [...currentRows("claims").values()], sourceKeyOf: (c) => idx.sourceKeyOf.get(c.source_ids?.[0]) || "", now });
  return { found: items.length, queue: syncQueue(items, { at: now.toISOString(), kinds: ["alert"] }) };
}

/** هشدارهای باز (تازه‌ترین اول). */
export function openAlerts({ now = new Date() } = {}) {
  return queueView({ now }).open.filter((q) => q.kind === "alert").sort((a, b) => String(b.detected_at).localeCompare(String(a.detected_at)) || b.spread - a.spread);
}
