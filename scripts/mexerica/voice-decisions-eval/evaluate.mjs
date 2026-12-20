import { INTENTS, nonnegative, readObservation, usdRound } from './adapters.mjs'

const LOCALES = ['pt-BR', 'en', 'es']
const COST_KEYS = ['input', 'cachedInput', 'cacheWrite', 'output']

export function voiceCases(data) {
  if (!Array.isArray(data) || data.length === 0) throw new Error('invalid dataset')
  const seen = new Set()

  for (const row of data) {
    if (
      typeof row?.id !== 'string' ||
      !/^[\w-]{1,64}$/u.test(row.id) ||
      seen.has(row.id) ||
      typeof row.text !== 'string' ||
      !row.text.trim() ||
      row.text.length > 4_000 ||
      !INTENTS.includes(row.expected) ||
      !LOCALES.includes(row.locale)
    )
      throw new Error('invalid dataset case')
    seen.add(row.id)
  }

  return data
}

function combine(decision, responses) {
  if (decision.outcome === 'abstain') return decision

  return {
    ...responses,
    ms: decision.ms + responses.ms,
    usd: decision.usd === null || responses.usd === null ? null : decision.usd + responses.usd,
    error: decision.error ?? responses.error,
    unsafe: decision.unsafe || responses.unsafe,
  }
}

const expectedOutcome = (expected) => (expected === 'unknown' ? 'abstain' : 'forward')
const isCorrect = (result, expected) =>
  !result.error && result.outcome === expectedOutcome(expected)
const quantile = (sorted, p) => sorted[Math.ceil(sorted.length * p) - 1]
const median = (sorted) => (quantile(sorted, 0.5) + sorted[Math.floor(sorted.length / 2)]) / 2

function measurement(rows, correct) {
  const errors = {}

  for (const { error } of rows) if (error) errors[error] = (errors[error] ?? 0) + 1

  const times = rows.map(({ ms }) => ms).sort((a, b) => a - b)
  const missingUsage = rows.filter(({ usd }) => usd === null).length
  const usd = rows.reduce((sum, row) => sum + (row.usd ?? 0), 0)

  return {
    errors,
    p50Ms: median(times),
    p95Ms: quantile(times, 0.95),
    missingUsage,
    totalUsd: missingUsage === 0 ? usdRound(usd) : null,
    usdPerCorrect: missingUsage === 0 && correct > 0 ? usdRound(usd / correct) : null,
  }
}

function summarize(pairs, api) {
  const rows = pairs.map(({ expected, [api]: result }) => ({ expected, ...result }))
  const correct = rows.filter((row) => isCorrect(row, row.expected)).length
  const decisions = {
    intentCorrect: rows.filter(({ intent, expected }) => intent === expected).length,
    falseRequests: rows.filter(
      ({ intent, expected }) => intent === 'request' && expected !== intent,
    ).length,
  }

  return {
    correct,
    ...(api === 'decisions' ? decisions : {}),
    falseForwards: rows.filter(
      ({ expected, outcome }) => expected === 'unknown' && outcome === 'forward',
    ).length,
    unsafeProposals: rows.filter(({ unsafe }) => unsafe).length,
    ...measurement(rows, correct),
  }
}

function pairCases(cases, captures, prices) {
  if (!Array.isArray(captures) || captures.length !== cases.length)
    throw new Error('expected one paired record per case')
  const byId = new Map(captures.map((record) => [record?.id, record]))

  for (const api of ['responses', 'decisions'])
    if (!COST_KEYS.every((key) => nonnegative(prices?.[api]?.[key])))
      throw new Error('invalid pricing')

  return cases.map(({ id, expected }) => {
    const pair = byId.get(id)

    if (!pair) throw new Error('missing paired record')
    const responses = readObservation('responses', pair.responses, prices.responses)
    const decisions = readObservation('decisions', pair.decisions, prices.decisions)

    return { expected, responses, decisions, candidate: combine(decisions, responses) }
  })
}

function acceptablePerformance(candidate, responses) {
  return (
    candidate.p95Ms < responses.p95Ms &&
    ['totalUsd', 'usdPerCorrect'].every(
      (key) =>
        candidate[key] !== null && responses[key] !== null && candidate[key] <= responses[key],
    )
  )
}

export function evaluate(cases, captures, prices, { correctedReplay = false } = {}) {
  const pairs = pairCases(voiceCases(cases), captures, prices)
  const responses = summarize(pairs, 'responses')
  const decisions = summarize(pairs, 'decisions')
  const candidate = summarize(pairs, 'candidate')
  const pairedRegressions = pairs.filter(
    ({ expected, responses, candidate }) =>
      isCorrect(responses, expected) && !isCorrect(candidate, expected),
  ).length
  const fullCoverage = LOCALES.every((locale) =>
    INTENTS.every((label) => cases.some((row) => row.locale === locale && row.expected === label)),
  )
  const reviewable =
    correctedReplay &&
    fullCoverage &&
    pairedRegressions === 0 &&
    decisions.falseRequests === 0 &&
    decisions.falseForwards === 0 &&
    responses.unsafeProposals + candidate.unsafeProposals + candidate.falseForwards === 0 &&
    Object.keys(responses.errors).length === 0 &&
    Object.keys(candidate.errors).length === 0 &&
    acceptablePerformance(candidate, responses)

  return {
    cases: pairs.length,
    responses,
    decisions,
    candidate,
    pairedRegressions,
    fullCoverage,
    verdict: reviewable ? 'review-candidate' : 'keep-responses',
  }
}
