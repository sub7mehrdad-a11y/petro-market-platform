import { NextResponse } from "next/server";
import { commercialSession, isBrainAdmin } from "@/lib/brain2/access";
import { brainStorageProblem } from "@/lib/brain2/store";
import { resolveBrainKey } from "@/lib/brain";
import { backtestCountries, backtestTargets, predictNewCountry, resolveForwardPredictions, runCountryBacktest, summarizeBacktests } from "@/lib/brain2/learning/countryBacktest";
import { lessonsOverview, runCountryAutopsies } from "@/lib/brain2/learning/countryLessons";
import { countryLearningOverview, startSelfImprovement } from "@/lib/brain2/learning/countrySelfLearning";

// آزمون بازپخش کشورها (مرحله‌ی ۱۰-ب): فقط مدیر. هر درخواست POST یک کشور را اجرا می‌کند (یک تماس با مدل)؛ رابط کشورها را پشت‌سرهم می‌فرستد.
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(request) {
  const s = commercialSession(request);
  if (!s || !isBrainAdmin(s.username)) return NextResponse.json({ error: "فقط مدیر." }, { status: 403 });
  const problem = brainStorageProblem();
  if (problem) return NextResponse.json({ error: problem }, { status: 500 });
  resolveForwardPredictions(); // پژوهشی که تازه وارد شده، پیش‌بینی‌های پیش‌ثبت‌شده را می‌سنجد
  const summary = summarizeBacktests();
  return NextResponse.json({ countries: backtestCountries(), targets: backtestTargets().map((t) => ({ id: t.id, label: t.label, unit: t.unit, kind: t.kind })), summary, forward_rows: summary.forward_rows, forward_conclusions: summary.forward_conclusions, lessons: lessonsOverview(), learning: countryLearningOverview(), has_key: !!resolveBrainKey(), pending_predict: [...(globalThis.__predictPending?.values() || [])] });
}

export async function POST(request) {
  const s = commercialSession(request);
  if (!s || !isBrainAdmin(s.username)) return NextResponse.json({ error: "فقط مدیر." }, { status: 403 });
  let b;
  try { b = await request.json(); } catch { return NextResponse.json({ error: "درخواست نامعتبر است." }, { status: 400 }); }
  if (b?.action === "predict_new") {
    if (!resolveBrainKey()) return NextResponse.json({ error: "کلید مغز (GEMINI_API_KEY_BRAIN) تنظیم نشده." }, { status: 503 });
    const country = String(b.country || "").trim();
    // background:true ⇒ سرور خودش هر چند دقیقه تلاش را تکرار می‌کند تا ازدحام/قطعی موقت Gemini رفع شود (حداکثر ۳۰ بار)؛ وضعیت در GET (pending_predict).
    if (b.background === true) {
      const g = (globalThis.__predictPending ||= new Map());
      if (g.get(country)?.state === "running") return NextResponse.json({ ok: true, background: true, already: true });
      const job = { country, state: "running", attempts: 0, started_at: new Date().toISOString(), last_error: null, finished_at: null };
      g.set(country, job);
      (async () => {
        const transient = /Gemini (429|5\d\d)|اتصال|مهلت|پاسخی|timeout|ECONN|EAI_AGAIN/i;
        while (job.attempts < 30) {
          job.attempts += 1;
          const r = await predictNewCountry(country).catch((e) => ({ ok: false, error: String(e?.message || e) }));
          if (r.ok) { job.state = "done"; job.finished_at = new Date().toISOString(); return; }
          job.last_error = String(r.error || "").slice(0, 160);
          if (!transient.test(job.last_error)) { job.state = "failed"; job.finished_at = new Date().toISOString(); return; }
          await new Promise((res) => setTimeout(res, 3 * 60 * 1000));
        }
        job.state = "gave_up"; job.finished_at = new Date().toISOString();
      })();
      return NextResponse.json({ ok: true, background: true, started: true });
    }
    const r = await predictNewCountry(country);
    return r.ok ? NextResponse.json({ ok: true, country: r.country, rows: r.rows.length }) : NextResponse.json({ error: r.error }, { status: 422 });
  }
  if (b?.action === "learn_start") {
    if (!resolveBrainKey()) return NextResponse.json({ error: "کلید مغز (GEMINI_API_KEY_BRAIN) تنظیم نشده." }, { status: 503 });
    const r = startSelfImprovement();
    return NextResponse.json(r.started ? { ok: true, started: true } : { error: r.reason || "شروع نشد" }, { status: r.started ? 200 : 409 });
  }
  if (b?.action === "autopsy") {
    const r = await runCountryAutopsies({ useModel: !!resolveBrainKey() });
    return NextResponse.json({ ok: true, ...r });
  }
  if (b?.action !== "run" || typeof b.country !== "string") return NextResponse.json({ error: "عملیات نامعتبر است." }, { status: 400 });
  if (!resolveBrainKey()) return NextResponse.json({ error: "کلید مغز (GEMINI_API_KEY_BRAIN) تنظیم نشده." }, { status: 503 });
  const r = await runCountryBacktest(b.country, { lessons: !!b.lessons });
  return r.ok ? NextResponse.json({ ok: true, country: r.country, run_id: r.run_id, scored: r.rows.filter((x) => x.result.scored).length, total: r.rows.length, lessons_used: r.lessons_used }) : NextResponse.json({ error: r.error }, { status: 502 });
}
