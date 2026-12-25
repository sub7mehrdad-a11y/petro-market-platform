"""
فراخوانی مشترک Gemini برای ربات‌های روزانه: سقف زمان برای هر تماس + مدل جایگزین.

چرا: از ۲۰۲۶-۱۱-۲۲ تا ۲۰۲۶-۱۲-۲۳ حدود یک‌چهارم اجراهای ربات‌ها از دست رفت، چون
gemini-3.6-flash گاهی ۵۰۳ (شلوغی) می‌داد یا اصلاً جواب نمی‌داد و مدل دیگری تعریف
نشده بود. همان لحظه مدل‌های دیگر با همان کلید جواب می‌دادند (سنجش ۲۰۲۶-۱۲-۲۵).

http_options.timeout روی client.interactions اثری نداشت (۲۰۲۶-۱۰-۰۴)، پس سقف زمان
با thread اعمال می‌شود.
"""

import os
import threading
import time

# ترتیب مهم است: کیفیت بهتر اول، سبک و پایدار آخر.
MODELS = [
    m.strip()
    for m in os.environ.get("GEMINI_MODELS", "gemini-3.6-flash,gemini-3.7-flash,gemini-3.5-flash-lite").split(",")
    if m.strip()
]
CALL_DEADLINE_SEC = int(os.environ.get("GEMINI_CALL_DEADLINE_SEC", "180"))
# سقف کل؛ باید از AGENT_TIMEOUT_SEC در run_agent.py (۹۰۰) کمتر بماند.
TOTAL_BUDGET_SEC = int(os.environ.get("GEMINI_TOTAL_BUDGET_SEC", "720"))
MIN_CALL_SEC = 30
ROUND_DELAY_SEC = 20


def call_with_deadline(fn, seconds):
    """fn را در thread جدا اجرا می‌کند و بعد از seconds ثانیه TimeoutError می‌دهد.
    thread گیرکرده کشته نمی‌شود ولی daemon است و جلوی خروج پروسه را نمی‌گیرد."""
    box = {}

    def runner():
        try:
            box["value"] = fn()
        except BaseException as e:  # noqa: BLE001
            box["error"] = e

    t = threading.Thread(target=runner, daemon=True)
    t.start()
    t.join(seconds)
    if t.is_alive():
        raise TimeoutError(f"مدل بعد از {seconds:.0f} ثانیه پاسخ نداد")
    if "error" in box:
        raise box["error"]
    return box["value"]


def generate(client, system_instruction, input, parse=lambda text: text, models=None,
             rounds=2, deadline=None, budget=None):
    """
    مدل‌ها را به‌ترتیب امتحان می‌کند و (خروجی parse، نام مدل) را برمی‌گرداند.
    parse باید برای خروجی نامعتبر خطا بدهد؛ آن هم مثل خطای API به تلاش بعدی می‌رود.
    اگر همه شکست بخورند RuntimeError می‌دهد.
    """
    deadline = deadline or CALL_DEADLINE_SEC
    end = time.monotonic() + (budget or TOTAL_BUDGET_SEC)
    last_error = None
    for round_no in range(1, rounds + 1):
        for model in models or MODELS:
            left = end - time.monotonic()
            if left < MIN_CALL_SEC:
                raise RuntimeError(f"مهلت کل تمام شد؛ آخرین خطا: {last_error}")
            started = time.monotonic()
            try:
                text = call_with_deadline(
                    lambda: client.interactions.create(
                        model=model, system_instruction=system_instruction, input=input
                    ).output_text,
                    min(deadline, left),
                )
                value = parse(text or "")
                print(f"[MODEL] {model} در {time.monotonic() - started:.0f} ثانیه پاسخ داد.")
                return value, model
            except Exception as e:  # noqa: BLE001 — هر خطای API/پارس باید به مدل بعدی برود
                last_error = f"{model}: {type(e).__name__}: {str(e)[:250]}"
                print(f"[WARN] دور {round_no} — {last_error}")
        if round_no < rounds:
            time.sleep(ROUND_DELAY_SEC)
    raise RuntimeError(f"هیچ مدلی پاسخ معتبر نداد؛ آخرین خطا: {last_error}")
