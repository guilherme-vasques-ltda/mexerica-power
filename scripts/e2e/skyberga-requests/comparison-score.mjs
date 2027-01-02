// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import { modelComparisonCases } from './cases.mjs'

const median = (values) => {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)

  return sorted.length
    ? sorted.length % 2
      ? sorted[middle]
      : (sorted[middle - 1] + sorted[middle]) / 2
    : null
}
const valid = (value) => Number.isFinite(value) && value >= 0
const complete = (values, predicate) => values.length > 0 && values.every(predicate)
const attemptKey = ({ round, id }) => `${round}/${id}`
const tally = (attempts, evidence, expected) => {
  const elapsed = attempts.map(({ ms }) => ms)
  const measured = attempts.map((attempt) => evidence.get(attemptKey(attempt)))
  const targets = measured.map((entry) => entry?.wrongItem)
  const calls = measured.map((entry) => entry?.modelCallsMs)
  const costs = measured.map((entry) => entry?.incrementalUsd)
  const hasCalls = complete(
    calls,
    (list) => Array.isArray(list) && list.length > 0 && list.every(valid),
  )

  return {
    attempts: attempts.length,
    expected,
    correct: attempts.filter(({ problems }) => !problems.length).length,
    falseDone: attempts.filter(({ outcome, problems }) => outcome === 'done' && problems.length)
      .length,
    wrongItem: complete(targets, (value) => typeof value === 'boolean')
      ? targets.filter(Boolean).length
      : null,
    elapsedMedianMs: median(elapsed),
    elapsedWorstMs: elapsed.length ? Math.max(...elapsed) : null,
    toolCallsMedian: median(attempts.map(({ calls }) => calls)),
    modelCallsMedian: hasCalls ? median(calls.map((list) => list.length)) : null,
    modelCallMedianMs: hasCalls ? median(calls.flat()) : null,
    modelTimePerRequestMedianMs: hasCalls
      ? median(calls.map((list) => list.reduce((a, b) => a + b)))
      : null,
    incrementalUsdPerRequest: complete(costs, valid)
      ? costs.reduce((a, b) => a + b) / costs.length
      : null,
  }
}

export function comparisonScore(attempts, evidenceRows = []) {
  const original = new Set(modelComparisonCases.slice(0, 10).map(({ id }) => id))
  const ids = new Set(modelComparisonCases.map(({ id }) => id))
  const rows = new Set()
  const evidence = new Map()

  for (const row of attempts) {
    const key = attemptKey(row)

    if (
      rows.has(key) ||
      !ids.has(row.id) ||
      ![1, 2, 3].includes(row.round) ||
      !Array.isArray(row.problems) ||
      !valid(row.ms) ||
      !Number.isInteger(row.calls) ||
      row.calls < 0
    )
      throw new Error(`Invalid or duplicated attempt: ${key}`)
    rows.add(key)
  }
  for (const entry of evidenceRows) {
    const key = attemptKey(entry)

    if (!rows.has(key) || evidence.has(key))
      throw new Error(`Unmatched or duplicated evidence: ${key}`)
    evidence.set(key, entry)
  }

  return {
    original: tally(
      attempts.filter(({ id }) => original.has(id)),
      evidence,
      30,
    ),
    new: tally(
      attempts.filter(({ id }) => !original.has(id)),
      evidence,
      30,
    ),
    total: tally(attempts, evidence, 60),
  }
}

const jsonl = (path) =>
  readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , attempts, evidence] = process.argv

  if (!attempts) throw new Error('comparison-score.mjs attempts.jsonl [evidence.jsonl]')
  console.log(
    JSON.stringify(comparisonScore(jsonl(attempts), evidence ? jsonl(evidence) : []), null, 2),
  )
}
