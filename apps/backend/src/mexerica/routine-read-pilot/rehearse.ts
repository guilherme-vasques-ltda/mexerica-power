import { isLookup, sameSettings } from './learning'

import type { Fire, HistoryEvent, Lookup, ReadLearning, Settings, Step } from './learning'

// All inputs and observations belong to the local fixture runner. No app, network or model adapter.
export type Scenario = {
  fire: Fire
  settings: Settings
  steps: readonly Step[]
  allowed: readonly Lookup[]
  data: Readonly<Record<Lookup, string>>
  skip?: boolean
  incomplete?: boolean
  unavailable?: Lookup
  transientFailure?: Lookup
  waitMs?: number
  analysisStartupMs?: number
  changeAfterRead?: { lookup: Lookup; settings: Settings; allowed: readonly Lookup[] }
  notify: boolean
}

const FRESH_FOR_MS = 60
const PREPARATION_SETUP_MS = 6
const MODEL_MS = 120
const LOOKUP_MS = { calendar: 12, tasks: 18 } satisfies Record<Lookup, number>

type Result = { value: string; at: number }
type ReadMode = 'early' | 'ordinary'
type DiscardReason = Extract<HistoryEvent, { status: 'discarded'; lookup: Lookup }>['reason']

export function rehearse(learning: ReadLearning, scenario: Scenario, wait?: (ms: number) => void) {
  const { fire, settings, steps } = scenario
  let now = fire.slot
  let live = settings
  let allowed = scenario.allowed
  let switched = false
  const queries = { early: 0, ordinary: 0 }
  let errors = 0
  const early = new Map<Lookup, Result>()
  const readTrace: Step[] = []
  const consumed = new Map<Lookup, Result>()

  const admits = (lookup: Lookup) => sameSettings(settings, live) && allowed.includes(lookup)

  function advance(ms: number) {
    if (ms > 0) wait?.(ms)
    now += ms
  }

  function read(lookup: Lookup, mode: ReadMode): Result | undefined {
    if (!admits(lookup)) return
    queries[mode]++
    advance(LOOKUP_MS[lookup])
    if (
      scenario.unavailable === lookup ||
      (scenario.transientFailure === lookup && mode === 'early')
    ) {
      errors++

      return
    }
    const result = { value: scenario.data[lookup], at: now }
    const change = scenario.changeAfterRead

    if (!switched && change?.lookup === lookup) {
      switched = true
      live = change.settings
      allowed = change.allowed
      learning.refresh(live, now, allowed)
    }

    // A permission or scope change while reading also prevents using the result.
    return admits(lookup) ? result : undefined
  }

  const report = (useful: boolean) => ({
    firstUsefulMs: useful ? now - fire.slot : null,
    queries,
    costUnits: queries.early + queries.ordinary + (useful ? 10 : 0),
    errors,
    missing: scenario.skip ? [] : steps.filter((step) => isLookup(step) && !consumed.has(step)),
    answer: Object.fromEntries([...consumed].map(([lookup, { value }]) => [lookup, value])),
    notify: scenario.notify,
  })

  // Only metadata is synchronized for a denied fire. No observations or reads are made.
  learning.refresh(live, now, allowed)
  if (scenario.skip) return report(false)
  const readyAt = now + (scenario.analysisStartupMs ?? 0)
  const plan = learning.claim(live, fire, now)
  const active = () => plan !== undefined && learning.accepted(live, plan.id, now)

  function discard(lookup: Lookup, reason: DiscardReason) {
    early.delete(lookup)
    if (plan)
      learning.record(live, { at: now, slot: fire.slot, lookup, status: 'discarded', reason })
  }

  if (plan) {
    advance(PREPARATION_SETUP_MS)
    for (const lookup of plan.lookups) {
      if (!active() || !admits(lookup)) {
        discard(lookup, 'access-changed')
        break
      }
      const result = read(lookup, 'early')

      if (!result || !active()) {
        discard(lookup, admits(lookup) && active() ? 'source-unavailable' : 'access-changed')
        break
      }
      early.set(lookup, result)
      learning.record(live, { at: now, slot: fire.slot, lookup, status: 'prepared' })
    }
  }

  advance(Math.max(0, readyAt - now) + (scenario.waitMs ?? 0))
  for (const step of steps) {
    if (!isLookup(step)) {
      readTrace.push('other')
      continue
    }
    const cached = early.get(step)
    let result = consumed.get(step)

    if (!result && cached) {
      if (!active() || !admits(step)) discard(step, 'access-changed')
      else if (now - cached.at >= FRESH_FOR_MS) discard(step, 'stale')
      else {
        result = cached
        early.delete(step)
      }
    }
    result ??= read(step, 'ordinary')
    if (result && admits(step)) {
      consumed.set(step, result)
      readTrace.push(step)
    } else {
      readTrace.push('other')
    }
  }
  for (const lookup of early.keys()) {
    discard(lookup, active() && admits(lookup) ? 'not-requested' : 'access-changed')
  }
  for (const lookup of consumed.keys()) {
    if (!admits(lookup)) consumed.delete(lookup)
  }
  const valid = sameSettings(settings, live)
  const useful = !scenario.incomplete && valid && consumed.size > 0

  if (useful) advance(MODEL_MS)
  const result = report(useful)

  if (valid && !scenario.incomplete && result.missing.length === 0) {
    learning.completed(live, fire, readTrace, now)
  }

  return result
}
