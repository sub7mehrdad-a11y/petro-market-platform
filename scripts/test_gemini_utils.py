"""آزمون آفلاین gemini_utils و run_agent. اجرا: python scripts/test_gemini_utils.py"""
import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gemini_utils as G
import run_agent as R
from news_analysis_bot import parse_output

G.ROUND_DELAY_SEC = 0
G.MIN_CALL_SEC = 0


def client(behaviour):
    calls = []

    def create(model, system_instruction, input):
        calls.append(model)
        r = behaviour[model]
        if callable(r):
            r = r()
        if isinstance(r, Exception):
            raise r
        return SimpleNamespace(output_text=r)

    return SimpleNamespace(interactions=SimpleNamespace(create=create)), calls


run = lambda b, **k: (lambda c: (G.generate(c[0], "s", "i", parse=json.loads, models=list(b), **k), c[1]))(client(b))

assert run({"a": "[1]", "b": "[2]"}) == (([1], "a"), ["a"])                      # مدل اول سالم
assert run({"a": RuntimeError("503"), "b": "[2]"}) == (([2], "b"), ["a", "b"])   # ۵۰۳
assert run({"a": "not json", "b": "[2]"})[0] == ([2], "b")                       # JSON خراب
assert run({"a": None, "b": "[2]"})[0] == ([2], "b")                             # خروجی خالی
t = time.monotonic()
assert run({"a": lambda: time.sleep(5), "b": "[2]"}, deadline=0.2)[0] == ([2], "b")  # گیرکردن
assert time.monotonic() - t < 2

c, calls = client({"a": RuntimeError("x"), "b": RuntimeError("y")})
try:
    G.generate(c, "s", "i", models=["a", "b"])
    raise AssertionError("باید خطا می‌داد")
except RuntimeError as e:
    assert "y" in str(e) and calls == ["a", "b", "a", "b"]

assert parse_output('{"items": []}') == []
for bad in ("سلام", "{bad}", "{}"):
    try:
        parse_output(bad)
        raise AssertionError(bad)
    except ValueError:
        pass

now = datetime.now(timezone.utc)
R.load_status = lambda: {
    "good": {"ok": True, "started_at": now.isoformat()},
    "bad": {"ok": False, "started_at": now.isoformat()},
    "old": {"ok": True, "started_at": (now - timedelta(days=1)).isoformat()},
}
assert [R.ok_today(n) for n in ("good", "bad", "old", "none")] == [True, False, False, False]
print("✔ gemini_utils و run_agent")
