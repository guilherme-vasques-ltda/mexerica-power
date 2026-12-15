import { expect, test } from 'bun:test'

import { runExperiment, summarize } from './experiment'

test('compares all strategies on the same inputs with deterministic results and charged retries', async () => {
  const experiment = await runExperiment()

  expect(await runExperiment()).toEqual(experiment)
  expect(experiment.map(({ strategy }) => strategy)).toEqual(['execution', 'strong', 'combined'])
  const inputs = experiment[0]!.runs.map(({ task }) => task)

  expect(inputs.length).toBeGreaterThan(8)
  for (const { runs, metrics } of experiment) {
    expect(runs.map(({ task }) => task)).toEqual(inputs)
    expect(metrics.totalCost).toBe(
      runs.flatMap(({ attempts }) => attempts).reduce((sum, { cost }) => sum + cost, 0),
    )
    expect(metrics.valid).toBe(runs.filter(({ valid }) => valid).length)
    expect(metrics.costPerValid).toBe(metrics.totalCost / metrics.valid)
  }
  expect(
    experiment[2]!.runs.some(({ attempts }) => attempts.some(({ role }) => role === 'advice')),
  ).toBe(true)
  expect(experiment[2]!.runs.some(({ valid }) => !valid)).toBe(true)
})

test('p95 uses nearest rank over all tasks; unsuccessful work costs units even with no valid outcome', () => {
  const runs = Array.from({ length: 20 }, (_, index) => ({
    task: String(index),
    valid: false,
    checks: 0,
    firstValid: false,
    latency: index + 1,
    attempts: [{ role: 'execution' as const, cost: 2 }],
  }))

  expect(summarize(runs)).toMatchObject({
    tasks: 20,
    valid: 0,
    totalCost: 40,
    costPerValid: null,
    p95Ms: 19,
    recovered: 0,
  })
})
