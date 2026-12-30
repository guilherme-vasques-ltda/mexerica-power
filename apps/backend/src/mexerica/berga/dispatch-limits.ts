export const LIMITS = {
  steps: 6,
  openRequests: 5,
  parkedRequests: 5,
  title: 120,
  prompt: 6000,
  turnKey: 200,
  summary: 1500,
  evidence: 2000,
  remaining: 1000,
  noticeSummary: 200,
  reason: 300,
  deadlineMs: 2 * 60 * 60_000,
  startLeaseMs: 2 * 60_000,
  deliveryLeaseMs: 5 * 60_000,
  // A running step with no run, question, queued message or report this long has stopped.
  stallMs: 5 * 60_000,
}
