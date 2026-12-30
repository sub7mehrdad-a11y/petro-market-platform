// اجرا فقط یک‌بار موقع بالاآمدن سرور (نگاه کن docs: instrumentation.js). کارگر صف ارسال
// ایمیل معرفی و زمان‌بند ارسال خودکار/گزارش هفتگی اینجا شروع می‌شن — فقط توی runtime نود (نه edge/proxy).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startOutreachWorker } = await import("./lib/outreachQueue.js");
    startOutreachWorker();
    const { startOutreachAuto } = await import("./lib/outreachAuto.js");
    startOutreachAuto();
    const { startOutreachFollowup } = await import("./lib/outreachFollowup.js");
    startOutreachFollowup();
    const { startEmailRepair } = await import("./lib/outreachEmailRepair.js");
    startEmailRepair();
    const { startBrainForecastAuto } = await import("./lib/brain2/forecastAuto.js");
    startBrainForecastAuto();
    const { startMemoryAuto } = await import("./lib/brain2/memoryAuto.js");
    startMemoryAuto();
    const { startScoringAuto } = await import("./lib/brain2/scoringAuto.js");
    startScoringAuto();
    const { startBot } = await import("./lib/bot/runner.js");
    startBot();
  }
}
