import fs from "fs";
import path from "path";
import { getSalesDir, salesStorageProblem, writeAtomic } from "./salesStore";

// فهرست سفارش‌های سال‌های قبل (Indicator List) — مثل گزارش فروش امسال فقط روی دیسک دائمی سرور (هرگز در مخزن گیت).
// یک فایل در هر زمان: بارگذاری تازه جایگزین قبلی می‌شود (فایل تیم تجمعی است).

const file = () => path.join(getSalesDir(), "sales_history.json");

export function readSalesHistory() {
  try {
    const j = JSON.parse(fs.readFileSync(file(), "utf-8"));
    return Array.isArray(j.rows) ? j : null;
  } catch {
    return null;
  }
}

export function saveSalesHistory({ rows, stats, filename, uploadedBy, rawBuffer, warningCount }) {
  const problem = salesStorageProblem();
  if (problem) throw new Error(problem);
  const doc = { uploaded_at: new Date().toISOString(), uploaded_by: uploadedBy || null, filename: filename || null, stats, warning_count: warningCount || 0, rows };
  writeAtomic(file(), JSON.stringify(doc));
  if (rawBuffer) {
    const dir = path.join(getSalesDir(), "uploads");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `history_${Date.now()}.xlsx`), rawBuffer);
  }
  return doc;
}

export function deleteSalesHistory() {
  const problem = salesStorageProblem();
  if (problem) throw new Error(problem);
  try {
    fs.unlinkSync(file());
    return true;
  } catch {
    return false;
  }
}
