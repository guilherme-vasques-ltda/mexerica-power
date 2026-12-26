# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
"""Read ui-events text from one device boot on stdin. Print only aggregates.

Missing milestones stay out of latency samples. Unexplained means no observed
plan, tool, decision or displayed text by the end of the capture. Reasoning
alone can be hidden. This is a proxy, not a measure of user comprehension.
"""
import json
import math
import re
import statistics
import sys


def distribution(samples):
    values = sorted(ns / 1_000_000 for ns in samples)
    if not values:
        return dict(count=0, median_ms=None, p90_ms=None)
    return dict(count=len(values), median_ms=statistics.median(values),
                p90_ms=values[math.ceil(len(values) * 0.9) - 1])


def summarize(lines):
    turns = {}
    for line in lines:
        if "turn_latency " not in line:
            continue
        fields = dict(re.findall(r"\b(event|action|send_ns|at_ns|outcome)=(\w+)", line))
        if fields.get("action") not in ("send", "retry"):
            continue
        if not all(fields.get(key, "").isdigit() for key in ("send_ns", "at_ns")):
            continue
        start = int(fields["send_ns"])
        elapsed = int(fields["at_ns"]) - start
        if elapsed < 0:
            continue
        turn = turns.setdefault(start, {"resends": 0})
        event = fields.get("event")
        if event == "resend":
            turn["resends"] += 1
        elif event == "end":
            turn["end"] = fields.get("outcome")
        elif event in ("start", "activity", "visible", "decision", "plan", "tool"):
            turn[event] = elapsed
            turn["retry"] = fields["action"] == "retry"

    sent = [t for t in turns.values() if "start" in t]
    finished = [t for t in sent if t.get("end") in ("completed", "failed", "cancelled")]
    silent = sum(not t.keys() & {"visible", "decision", "plan", "tool"} for t in finished)
    return dict(sent=len(sent), finished=len(finished),
                activity=distribution(t["activity"] for t in finished if "activity" in t),
                visible=distribution(t["visible"] for t in finished if "visible" in t),
                unexplained_pct=100 * silent / len(finished) if finished else None,
                manual_retries=sum(t["retry"] for t in sent),
                fresh_reposts=sum(t["resends"] for t in sent))


if __name__ == "__main__":
    print(json.dumps(summarize(sys.stdin)))
