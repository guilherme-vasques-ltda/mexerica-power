# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
"""Read ui-events text from one device boot on stdin. Print only aggregates.

Missing milestones stay out of latency samples. Unexplained means no observed
plan, tool, decision or displayed text by the end of the capture. Reasoning
alone can be hidden. This is a proxy, not a measure of user comprehension.
Top-level fields retain the send/retry baseline. by_action measures from each
segment's own start (attachment for follow), never across a human pause.
continued_sends counts distinct local chains, not end-to-end samples. Only
completed, cancelled and failed segments enter distributions. Other outcomes
still report coverage. A resume is a decision, not proof of model activity;
visible is a foreground Markdown appearance, not proof of reading. In raw
events, tool and decision durations intersect for overlap_ns; do not sum them.
"""
import json
import math
import re
import statistics
import sys

ACTIONS = ("send", "retry", "decision", "follow")
MARKS = ("transport", "activity", "reasoning", "plan", "tool", "decision",
         "resume", "denied", "text", "visible")
FINISHED = ("completed", "failed", "cancelled")
OUTCOMES = FINISHED + ("replaced", "queued", "offline", "detached", "incomplete")


def distribution(samples):
    values = sorted(ns / 1_000_000 for ns in samples)
    if not values:
        return dict(count=0, median_ms=None, p90_ms=None)
    return dict(count=len(values), median_ms=statistics.median(values),
                p90_ms=values[math.ceil(len(values) * 0.9) - 1])


def metrics(segments):
    finished = [t for t in segments if t.get("end") in FINISHED]
    silent = sum(not t.keys() & {"visible", "decision", "plan", "tool"} for t in finished)
    return dict(finished=len(finished),
                unexplained_pct=100 * silent / len(finished) if finished else None,
                **{mark: distribution(t[mark] for t in finished if mark in t) for mark in MARKS})


def breakdown(segments):
    outcomes = {}
    for outcome in OUTCOMES:
        group = [t for t in segments if t.get("end", "incomplete") == outcome]
        if group:
            outcomes[outcome] = dict(count=len(group),
                                     **{mark: sum(mark in t for t in group) for mark in MARKS})
    return dict(started=len(segments), outcomes=outcomes, **metrics(segments))


def summarize(lines):
    turns = {}
    for line in lines:
        if "turn_latency " not in line:
            continue
        fields = dict(re.findall(r"\b(event|action|start_ns|send_ns|at_ns|outcome|chain)=([\w-]+)", line))
        action = fields.get("action")
        if action not in ACTIONS:
            continue
        origin = fields.get("start_ns", fields.get("send_ns", ""))
        if not origin.isdecimal() or not fields.get("at_ns", "").isdecimal():
            continue
        start = int(origin)
        elapsed = int(fields["at_ns"]) - start
        if elapsed < 0:
            continue
        turn = turns.setdefault((action, start), {"action": action, "resends": 0})
        event = fields.get("event")
        if event == "resend":
            turn["resends"] += 1
        elif event == "end" and fields.get("outcome") in OUTCOMES:
            turn["end"] = fields["outcome"]
        elif event == "start" or event in MARKS:
            turn[event] = min(elapsed, turn.get(event, elapsed))
            if event == "start" and "chain" in fields:
                turn["chain"] = fields["chain"]

    groups = {a: [t for t in turns.values() if "start" in t and t["action"] == a] for a in ACTIONS}
    sent = groups["send"] + groups["retry"]
    origins = {t["chain"] for t in sent if "chain" in t}
    continued = {t["chain"] for t in groups["decision"] + groups["follow"] if t.get("chain") in origins}
    return dict(sent=len(sent), **metrics(sent),
                continued_sends=len(continued),
                by_action={a: breakdown(group) for a, group in groups.items()},
                manual_retries=len(groups["retry"]),
                fresh_reposts=sum(t["resends"] for t in sent))


if __name__ == "__main__":
    print(json.dumps(summarize(sys.stdin)))
