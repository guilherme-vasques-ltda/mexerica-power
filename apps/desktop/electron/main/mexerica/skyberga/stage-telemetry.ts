// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const stages = ['axMs', 'filterMs', 'jevMs', 'validationMs', 'executionMs'] as const

type Stage = (typeof stages)[number]
export function createStageTelemetry() {
  const metrics = new Map<Stage, number[]>(stages.map((stage) => [stage, []]))

  return {
    record(stage: Stage, ms: number) {
      if (!Number.isFinite(ms) || ms < 0) return
      const samples = metrics.get(stage)!

      if (samples.length === 512) samples.shift()
      samples.push(ms)
    },
    snapshot() {
      return Object.fromEntries(
        [...metrics].map(([stage, samples]) => {
          const ordered = samples.toSorted((a, b) => a - b)
          const percentile = (p: number) => ordered[Math.ceil(ordered.length * p) - 1] ?? null

          return [
            stage,
            {
              count: ordered.length,
              p50: percentile(0.5),
              p95: percentile(0.95),
              p99: percentile(0.99),
            },
          ]
        }),
      )
    },
  }
}
