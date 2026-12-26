# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "mexerica"))
from turn_latency import summarize


class TurnLatencyTest(unittest.TestCase):
    def test_continuation_is_not_a_second_send(self):
        lines = []

        def segment(action, start, outcome, marks):
            send = "unknown" if action == "follow" else start
            for mark, ms in marks:
                chain = "abc-123" if action in ("send", "decision") else f"abc-{start}"
                lines.append(f"turn_latency event={mark} chain={chain} action={action} start_ns={start} "
                             f"send_ns={send} at_ns={start + ms * 1_000_000} outcome={outcome}")

        segment("send", 1, "completed", [("start", 0), ("activity", 1000), ("tool", 1000),
                                          ("decision", 1100), ("end", 1200)])
        segment("decision", 9_000_000_000, "completed", [("start", 0), ("resume", 0),
                                                         ("transport", 20), ("activity", 200),
                                                         ("text", 200), ("end", 300), ("visible", 450)])
        segment("follow", 12_000_000_000, "failed", [("start", 0), ("transport", 10), ("end", 20)])
        segment("retry", 13_000_000_000, "queued", [("start", 0), ("end", 20)])
        segment("decision", 14_000_000_000, "unknown", [("start", 0)])
        result = summarize(reversed(lines))
        self.assertEqual(result["visible"]["count"], 0)
        self.assertEqual(result["continued_sends"], 1)
        self.assertNotIn("abc-", str(result))
        actions = result["by_action"]
        self.assertEqual(actions["send"]["activity"]["median_ms"], 1000)
        self.assertEqual(actions["decision"]["visible"]["p90_ms"], 450)
        self.assertEqual(actions["decision"]["text"]["median_ms"], 200)
        self.assertEqual(actions["decision"]["transport"]["median_ms"], 20)
        self.assertEqual(actions["decision"]["resume"]["median_ms"], 0)
        self.assertEqual(actions["decision"]["started"], 2)
        self.assertEqual(actions["decision"]["outcomes"]["incomplete"]["count"], 1)
        self.assertEqual(actions["follow"]["outcomes"]["failed"]["transport"], 1)
        self.assertEqual(actions["follow"]["unexplained_pct"], 100)
        self.assertEqual(actions["retry"]["finished"], 0)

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
