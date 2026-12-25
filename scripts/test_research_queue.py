"""آزمون اولویت تحقیق کشورها و ستون‌های Trade Map:  python scripts/test_research_queue.py  (روی خروجی ساخته‌شده در data/brain)"""
import copy
import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_brain as B  # noqa: E402
import research_queue as R  # noqa: E402

rows, closed = B.build_research_queue()
by = {r["country"]: r for r in rows}


class TradeMapColumns(unittest.TestCase):
    def test_tariff_is_percent_and_concentration_is_ratio(self):
        imp = {c: t["imports_2025"] for c, t in B.trade_map.items() if t.get("imports_2025")}
        self.assertEqual((imp["مصر"]["avg_tariff_pct"], imp["مصر"]["supplier_concentration"], imp["مصر"]["avg_supplier_distance_km"]), (2.6, 0.4, 2643))
        self.assertGreater(max(i["avg_tariff_pct"] or 0 for i in imp.values()), 5, "تعرفه درصد است؛ اگر همه زیر ۱ باشند ستون تمرکز به‌جایش خوانده شده")
        self.assertTrue(all(0 <= i["supplier_concentration"] <= 1 for i in imp.values() if i["supplier_concentration"] is not None))


class Queue(unittest.TestCase):
    def test_only_unresearched_and_no_blocked(self):
        self.assertFalse(set(by) & set(B.all_profiles))
        self.assertFalse(set(by) & ({"ایران"} | set(B.cfg["research_queue"]["blocked"])))
        self.assertEqual({e["country"] for e in closed}, set(B.cfg["research_queue"]["blocked"]))

    def test_order_and_ranges(self):
        self.assertEqual([r["rank"] for r in rows], list(range(1, len(rows) + 1)))
        self.assertEqual([r["score"] for r in rows], sorted((r["score"] for r in rows), reverse=True))
        self.assertTrue(all(r["rank_lo"] <= r["rank_hi"] and 0 <= r["score"] <= 100 for r in rows))
        self.assertEqual(rows, B.build_research_queue()[0], "خروجی تکرارپذیر است")

    def test_factors(self):
        self.assertIn("restricted", by["آلمان"]["factors"])
        self.assertIn("restricted", by["ژاپن"]["factors"])
        self.assertIn("net_exporter", by["چین"]["factors"])
        self.assertEqual(by["مصر"]["factors"], [])

    def test_restricted_names_exist(self):
        rc = B.cfg["research_queue"]
        self.assertFalse([c for c in rc["restricted_countries"] + list(rc["blocked"]) + rc["skip"] if c not in B.trade_map], "نام ناشناخته در تنظیمات")

    def test_iran_exports_are_floor_of_size(self):
        tm = {"الف": copy.deepcopy(B.trade_map["گرجستان"])}
        H = {"log_scale": B.log_scale, "lin": B.lin, "haversine": B.haversine, "suspect": lambda uv: False}
        run = lambda ir: R.build(tm, set(), B.cfg, {}, {}, {"الف": ir}, {}, H, {}, {})[0][0]
        self.assertGreater(run(20000)["components"]["size"], run(300)["components"]["size"])
        self.assertIsNone(run(300)["distance_km"])
        self.assertIn("فاصله", run(300)["data_gaps"])

    def test_rank_corr(self):
        a = {c: i for i, c in enumerate("abcdef")}
        self.assertEqual(R.rank_corr(a, a), 1)
        self.assertEqual(R.rank_corr(a, {c: -v for c, v in a.items()}), -1)

    def test_saved_output_matches(self):
        saved = json.load(open(os.path.join(B.DATA, "brain", "research_queue.json"), encoding="utf-8"))
        self.assertEqual([r["country"] for r in saved["countries"]], [r["country"] for r in rows])
        self.assertEqual(saved["check"], B.queue_check(B.build_scores()))


if __name__ == "__main__":
    unittest.main()
