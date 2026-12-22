// MEP-1574: decides, from the tool steps of one turn, when it has gone on long enough to pause.
// It reads steps and keeps only counts, tool names and a few step signatures: never an argument,
// a result or an error text leaves it. It does not stop anything; the guard acts on its verdict.
import { callSignature } from '@/mexerica/turn-guards/repeat-detector'

import type { TurnPauseLimits } from '@/config/mexerica-turn-pause'
import type { ObservedToolCall } from '@/mexerica/turn-guards/repeat-detector'

export type PauseCode = 'repeat' | 'cycle' | 'error'

export type PauseVerdict = { code: PauseCode; count: number; tool: string | null }

/** What a pause may say about the work already done: names and counts, nothing else. */
export type PauseSummary = {
  steps: number
  failed: number
  tools: { name: string; count: number }[]
}

export type PausedToolUpdate = ObservedToolCall & {
  mcpToolId?: string
  acpCall?: { tool?: string; didNotRun?: true }
  rawOutput?: unknown
  status?: string
}

const MAX_PERIOD = 4
const MAX_TRACKED = 256
const MAX_TOOLS = 16
const TOP_TOOLS = 5

const TERMINAL = new Set(['completed', 'failed', 'cancelled'])

/** A tool name that is safe to show and to hand the model: an identifier, never free text or a token. */
export function safeToolName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  if (!/^[\w.:-]{1,64}$/u.test(value) || /[A-Za-z0-9]{25,}|\d{6,}/u.test(value)) return null
  if (/^(sk|pk|rk|gh[pos]|xox[a-z]|AKIA|ya29)[-_.]/iu.test(value)) return null

  return value
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function failedStep(update: PausedToolUpdate, tool: string | null): boolean {
  if (update.status === 'failed') return true
  const output = record(update.rawOutput)
  const mcp = record(output?.result) ?? output

  return Boolean(tool?.startsWith('mcp__') && mcp?.isError === true)
}

function dropOldest(map: Map<string, unknown> | Set<string>) {
  for (const key of map.keys()) {
    map.delete(key)

    return
  }
}

type Seen = { tool: string | null; signature: string | null }

export function createPauseObserver(limits: TurnPauseLimits) {
  const seen = new Map<string, Seen>()
  const inFlight = new Set<string>()
  const parallel = new Set<string>()
  const counted = new Set<string>()
  const repeats = new Map<string, { count: number; tool: string | null }>()
  const names = new Map<string, number>()
  const history: string[] = []
  let errorRun = 0
  let lastTool: string | null = null
  let steps = 0
  let failed = 0

  const noteStart = (id: string) => {
    inFlight.add(id)
    if (inFlight.size > 1) for (const other of inFlight) parallel.add(other)
  }

  const cycleFound = (): number | null => {
    for (let period = 2; period <= MAX_PERIOD; period++) {
      const span = period * limits.cycle

      if (history.length < span) continue
      const tail = history.slice(-span)

      if (
        new Set(tail.slice(0, period)).size > 1 &&
        tail.every((entry, index) => entry === tail[index % period])
      )
        return limits.cycle
    }

    return null
  }

  const verdict = (): PauseVerdict | null => {
    const tool = lastTool

    for (const entry of repeats.values())
      if (entry.count >= limits.repeat)
        return { code: 'repeat', count: entry.count, tool: entry.tool }
    const cycle = cycleFound()

    if (cycle !== null) return { code: 'cycle', count: cycle, tool }
    if (errorRun >= limits.error) return { code: 'error', count: errorRun, tool }

    return null
  }

  return {
    observe(update: PausedToolUpdate): PauseVerdict | null {
      const id = update.toolCallId
      const known = seen.get(id) ?? { tool: null, signature: null }
      const tool = safeToolName(update.acpCall?.tool ?? update.mcpToolId) ?? known.tool
      const signature =
        callSignature(update.acpCall?.tool ?? update.title, update.rawInput) ?? known.signature

      seen.set(id, { tool, signature })
      if (seen.size > MAX_TRACKED) dropOldest(seen)
      if (!TERMINAL.has(update.status ?? '')) {
        if (!counted.has(id)) noteStart(id)

        return null
      }
      inFlight.delete(id)
      if (counted.has(id)) return null
      counted.add(id)
      if (counted.size > MAX_TRACKED * 4) dropOldest(counted)
      const batch = parallel.delete(id)

      if (inFlight.size === 0) parallel.clear()
      // A call that never ran, or was cut short, or ran beside others, says nothing about looping.
      if (update.status === 'cancelled' || update.acpCall?.didNotRun || batch) return null
      const bad = failedStep(update, tool)

      steps++
      lastTool = tool
      if (bad) failed++
      if (tool) {
        names.set(tool, (names.get(tool) ?? 0) + 1)
        if (names.size > MAX_TOOLS) dropOldest(names)
      }
      errorRun = bad ? errorRun + 1 : 0
      history.push(`${signature ?? tool ?? 'step'}|${bad ? 'e' : 'ok'}`)
      if (history.length > MAX_PERIOD * limits.cycle) history.shift()
      if (signature) {
        const count = (repeats.get(signature)?.count ?? 0) + 1

        repeats.delete(signature)
        repeats.set(signature, { count, tool })
        if (repeats.size > MAX_TRACKED) dropOldest(repeats)
      }

      return verdict()
    },
    /** The verdict as it stands now, for a guard that had to hold its pause back. */
    current: verdict,
    /** A tool call has started and not ended: the turn is still doing something. */
    running: () => inFlight.size > 0,
    summary(): PauseSummary {
      return {
        steps,
        failed,
        tools: [...names]
          .sort((a, b) => b[1] - a[1])
          .slice(0, TOP_TOOLS)
          .map(([name, count]) => ({ name, count })),
      }
    },
  }
}
