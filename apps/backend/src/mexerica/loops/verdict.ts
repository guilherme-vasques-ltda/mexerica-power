// Structured optional `## Verdict` / `## Veredito` tail for Loop check reports
// (adapted from HKUDS/Vibe-Trading, MIT). Pure: no clock, no storage.
// Keeps the previous run's snapshot one level deep so readers immediately see
// what changed between checks without re-reading full prose.

export const MAX_VERDICT_ITEMS = 50
export const MAX_VERDICT_REASON = 160

const HEADING_RE = /^##[ \t]+(?:Verdict|Veredito)[ \t]*$/imu
const NEXT_HEADING_RE = /^##[ \t]/mu
const ITEM_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u
const ITEM_STATE_RE = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/u

function parseVerdictLine(line: string): LoopVerdictItem | null {
  if (!line.startsWith('- ')) return null
  const rest = line.slice(2).trimStart()
  const colon = rest.indexOf(':')

  if (colon <= 0) return null
  const item = rest.slice(0, colon).trim()

  if (!ITEM_KEY_RE.test(item)) return null
  const afterColon = rest.slice(colon + 1).trimStart()
  const dash = afterColon.indexOf(' - ')
  const rawState = (dash === -1 ? afterColon : afterColon.slice(0, dash)).trim()

  if (!ITEM_STATE_RE.test(rawState)) return null
  const rawReason = dash === -1 ? '' : afterColon.slice(dash + 3).trim()
  const reason = rawReason ? rawReason.slice(0, MAX_VERDICT_REASON) : undefined

  return { item, state: rawState.toUpperCase(), ...(reason ? { reason } : {}) }
}

export type LoopVerdictItem = {
  item: string
  state: string
  reason?: string
}

export type LoopVerdictChange = {
  item: string
  from: string | null
  to: string | null
  kind: 'added' | 'removed' | 'changed' | 'unchanged'
}

export type LoopVerdictSnapshot = {
  recordedAt: string
  parse: 'ok' | 'contract_violation'
  outcome: string
  items: LoopVerdictItem[]
}

export type LoopVerdictRecord = LoopVerdictSnapshot & {
  changes: LoopVerdictChange[]
  previous?: LoopVerdictSnapshot
}

const snapshotOf = (record: LoopVerdictRecord): LoopVerdictSnapshot => ({
  recordedAt: record.recordedAt,
  parse: record.parse,
  outcome: record.outcome,
  items: record.items,
})

function deriveOutcome(items: readonly LoopVerdictItem[]): string {
  const first = items[0]

  if (!first) return 'empty'
  const states = new Set(items.map((entry) => entry.state))

  return states.size === 1 ? first.state : 'mixed'
}

export function computeVerdictChanges(
  current: readonly LoopVerdictItem[],
  previous?: readonly LoopVerdictItem[],
): LoopVerdictChange[] {
  const prevByKey = new Map((previous ?? []).map((entry) => [entry.item.toUpperCase(), entry]))
  const seen = new Set<string>()
  const changes: LoopVerdictChange[] = []

  for (const entry of current) {
    const key = entry.item.toUpperCase()

    seen.add(key)
    const prior = prevByKey.get(key)

    if (!prior) {
      changes.push({ item: entry.item, from: null, to: entry.state, kind: 'added' })
    } else if (prior.state === entry.state) {
      changes.push({ item: entry.item, from: prior.state, to: entry.state, kind: 'unchanged' })
    } else {
      changes.push({ item: entry.item, from: prior.state, to: entry.state, kind: 'changed' })
    }
  }
  for (const prior of previous ?? []) {
    const key = prior.item.toUpperCase()

    if (!seen.has(key)) {
      changes.push({ item: prior.item, from: prior.state, to: null, kind: 'removed' })
    }
  }

  return changes
}

/**
 * Parses an optional `## Verdict` or `## Veredito` section. Returns `null` when
 * no such heading is present so plain-text updates stay silent with no warning.
 * A malformed body degrades to `contract_violation` instead of guessing states.
 */
export function parseVerdictRecord(
  text: string,
  previous: LoopVerdictRecord | undefined,
  now: Date,
): LoopVerdictRecord | null {
  const heading = HEADING_RE.exec(text)

  if (!heading) return null
  const after = text.slice(heading.index + heading[0].length)
  const next = NEXT_HEADING_RE.exec(after)
  const body = next ? after.slice(0, next.index) : after
  const items: LoopVerdictItem[] = []
  const seen = new Set<string>()
  let invalid = false

  for (const rawLine of body.split(/\r?\n/u)) {
    const line = rawLine.trim()

    if (!line) continue
    const parsed = parseVerdictLine(line)

    if (!parsed || items.length >= MAX_VERDICT_ITEMS) {
      invalid = true
      break
    }
    const key = parsed.item.toUpperCase()

    if (seen.has(key)) {
      invalid = true
      break
    }
    seen.add(key)
    items.push(parsed)
  }

  const prevSnapshot = previous ? snapshotOf(previous) : undefined
  // Keep the last valid snapshot as baseline across a malformed report so ok -> bad -> ok still diffs.
  const baselineSnapshot = prevSnapshot?.parse === 'ok' ? prevSnapshot : previous?.previous

  if (invalid) {
    return {
      recordedAt: now.toISOString(),
      parse: 'contract_violation',
      outcome: 'contract_violation',
      items: [],
      changes: [],
      ...(baselineSnapshot ? { previous: baselineSnapshot } : {}),
    }
  }

  return {
    recordedAt: now.toISOString(),
    parse: 'ok',
    outcome: deriveOutcome(items),
    items,
    changes:
      baselineSnapshot?.parse === 'ok' ? computeVerdictChanges(items, baselineSnapshot.items) : [],
    ...(baselineSnapshot ? { previous: baselineSnapshot } : {}),
  }
}
