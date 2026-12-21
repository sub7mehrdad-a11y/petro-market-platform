import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";
import { compareYears, parseIndicatorListXlsx } from "@/lib/salesHistory";
import { deleteSalesHistory, readSalesHistory, saveSalesHistory } from "@/lib/salesHistoryStore";
import { readEffectiveSnapshots } from "@/lib/salesContractsStore";
import { salesStorageProblem } from "@/lib/salesStore";
import { todayIso } from "@/lib/salesFormat";

// مقایسه‌ی سالانه‌ی فروش: فهرست سفارش‌های سال‌های قبل (Indicator List) + گزارش فروش امسال. فقط نقش «بازرگانی» (proxy.js).
export const dynamic = "force-dynamic";
const MAX_BYTES = 8 * 1024 * 1024;

function currentFirmRows() {
  const snaps = readEffectiveSnapshots();
  const latest = snaps[snaps.length - 1];
  return latest ? latest.rows.filter((r) => r.stage === "firm") : []; // قاعده‌ی «فقط پرداخت‌دار» قبلاً اعمال شده
}

export async function GET() {
  const h = readSalesHistory();
  return NextResponse.json({
    history: h ? { uploaded_at: h.uploaded_at, uploaded_by: h.uploaded_by, filename: h.filename, stats: h.stats, warning_count: h.warning_count } : null,
    comparison: h ? compareYears(h.rows, currentFirmRows(), { today: todayIso() }) : null,
    storage_problem: salesStorageProblem(),
  });
}

export async function POST(request) {
  let form;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "درخواست نامعتبر است (فایل ارسال نشد)." }, { status: 400 });
  }
  const file = form.get("file");
  if (!file || typeof file === "string") return NextResponse.json({ error: "فایل اکسل انتخاب نشده." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "حجم فایل بیش از ۸ مگابایت است." }, { status: 413 });
  if (!/\.xlsx$/i.test(file.name || "")) return NextResponse.json({ error: "فقط فایل .xlsx قبول است." }, { status: 400 });

  const buffer = Buffer.from(await file.arrayBuffer());
  let parsed;
  try {
    parsed = await parseIndicatorListXlsx(buffer);
  } catch {
    return NextResponse.json({ error: "فایل خوانده نشد؛ مطمئن شوید اکسل سالم (.xlsx) است." }, { status: 400 });
  }
  if (!parsed.rows.length) return NextResponse.json({ error: parsed.errors[0]?.message || parsed.errors[0] || "هیچ سفارش قطعی (Reg. Id عددی) پیدا نشد.", stats: parsed.stats }, { status: 422 });

  const preview = { stats: parsed.stats, warnings: parsed.warnings, errors: parsed.errors, comparison: compareYears(parsed.rows, currentFirmRows(), { today: todayIso() }) };
  if (form.get("save") !== "1") return NextResponse.json({ ok: true, saved: false, preview });

  const problem = salesStorageProblem();
  if (problem) return NextResponse.json({ error: problem, preview }, { status: 500 });
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  try {
    saveSalesHistory({ rows: parsed.rows, stats: parsed.stats, filename: file.name, uploadedBy: session?.username, rawBuffer: buffer, warningCount: parsed.warnings.length });
    return NextResponse.json({ ok: true, saved: true, preview });
  } catch (err) {
    return NextResponse.json({ error: `ذخیره نشد: ${err.message}`, preview }, { status: 500 });
  }
}

export async function DELETE() {
  try {
    return NextResponse.json({ ok: deleteSalesHistory() });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
