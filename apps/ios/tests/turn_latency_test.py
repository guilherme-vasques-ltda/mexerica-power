# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "mexerica"))
from turn_latency import summarize


class TurnLatencyTest(unittest.TestCase):
    def test_separate_samples(self):
        def events(number, action, marks):
            start = number * 100_000_000
            for mark, ms in marks:
                yield (f"turn_latency event={mark} action={action} send_ns={start} "
                       f"at_ns={start + ms * 1_000_000} outcome=completed")

        lines = list(events(1, "send", [("start", 0), ("activity", 1), ("tool", 1),
                                        ("reconnect", 2), ("end", 4), ("visible", 5)]))
        lines.extend(events(2, "retry", [("start", 0), ("resend", 1), ("activity", 3),
                                         ("plan", 3), ("end", 5)]))
        lines.extend(events(3, "send", [("start", 0), ("transport", 1), ("end", 4)]))
        lines.extend(events(4, "follow", [("start", 0), ("activity", 1), ("end", 2)]))
        result = summarize(lines)
        self.assertEqual(result["activity"], dict(count=2, median_ms=2, p90_ms=3))
        self.assertEqual(result["visible"], dict(count=1, median_ms=5, p90_ms=5))
        self.assertEqual(result["unexplained_pct"], 100 / 3)
        self.assertEqual((result["manual_retries"], result["fresh_reposts"]), (1, 1))
        self.assertIsNone(summarize([])["visible"]["median_ms"])


if __name__ == "__main__":
    unittest.main()
