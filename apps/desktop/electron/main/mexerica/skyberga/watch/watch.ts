// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { WatchPhase } from '../../../../../../../packages/skyberga/src/watch.ts'
import { watchActive } from '../../../../../../../packages/skyberga/src/watch.ts'

export const WATCH_INTERVAL_MS = 5_000
export const WATCH_HOUR_MS = 60 * 60_000
const CLOCK_GRACE_MS = 2_500
const PULSE_MS = 1_000

export type WatchRead =
  | {
      kind: 'text'
      lines: readonly string[]
      place?: string
      secret?: boolean
      localOnly?: readonly string[]
    }
  | { kind: 'busy' | 'unavailable' | 'closed' }

type Evidence = 'found' | 'wait' | 'uncertain'
type Job<Target> = {
  target: Target
  condition: string
  until: number
  phase: WatchPhase
  previous: ReadonlyMap<string, number> | null
  place?: string | null
  mayShare: boolean
  checked: boolean
  request: AbortController | null
}

type Options<Target> = {
  read: (target: Target, signal: AbortSignal) => Promise<WatchRead>
  match: (condition: string, lines: readonly string[]) => Evidence
  assess?: (
    condition: string,
    lines: readonly string[],
    place: string,
    signal: AbortSignal,
    valid: () => boolean,
  ) => Promise<boolean>
  changed: (state: { phase: WatchPhase; until: number } | null) => void
  now?: () => number
  monotonic?: () => number
}

const paused = (phase: WatchPhase) => phase === 'paused' || phase === 'sleep'

function count(lines: readonly string[]) {
  const result = new Map<string, number>()

  for (const line of lines) result.set(line, (result.get(line) ?? 0) + 1)

  return result
}

function added(before: ReadonlyMap<string, number>, after: ReadonlyMap<string, number>) {
  return [...after].flatMap(([line, n]) => (n > (before.get(line) ?? 0) ? [line] : []))
}

function comparable(
  before: ReadonlyMap<string, number>,
  after: ReadonlyMap<string, number>,
  fresh: readonly string[],
) {
  const gone = [...before].filter(([line, count]) => count > (after.get(line) ?? 0)).length

  return gone <= 2 && gone * 2 <= Math.max(before.size, 2) && fresh.length <= 12
}

export function createWatch<Target>({
  read,
  match,
  assess,
  changed,
  now = Date.now,
  monotonic = () => performance.now(),
}: Options<Target>) {
  let job: Job<Target> | null = null
  let tick: ReturnType<typeof setTimeout> | undefined
  let deadline: ReturnType<typeof setTimeout> | undefined
  const stamp = () => ({ wall: now(), steady: monotonic() })

  function jumped(before: ReturnType<typeof stamp>, maxDelay = Infinity) {
    const elapsed = now() - before.wall
    const steady = monotonic() - before.steady

    return Math.abs(elapsed - steady) > CLOCK_GRACE_MS || elapsed > maxDelay
  }

  function publish(current: Job<Target>) {
    changed({ phase: current.phase, until: current.until })
  }

  function finish(phase: WatchPhase) {
    if (!job || !watchActive(job.phase)) return
    clearTimeout(tick)
    clearTimeout(deadline)
    job.request?.abort()
    job.request = null
    job.previous = null
    job.phase = phase
    publish(job)
  }

  function pause(phase: 'paused' | 'sleep') {
    if (!job || !watchActive(job.phase) || job.phase === 'sleep' || job.phase === phase) return
    clearTimeout(tick)
    job.request?.abort()
    job.request = null
    job.previous = null
    if (phase === 'sleep') job.mayShare = false
    job.phase = phase
    publish(job)
  }

  function resume(phase: 'paused' | 'sleep') {
    if (job?.phase !== phase) return
    if (now() >= job.until) return finish('expired')
    job.phase = 'watching'
    publish(job)
    void look(job)
  }

  function later(current: Job<Target>) {
    clearTimeout(tick)
    const scheduled = stamp()

    tick = setTimeout(() => {
      if (job !== current) return
      if (jumped(scheduled, WATCH_INTERVAL_MS + CLOCK_GRACE_MS)) pause('sleep')
      else void look(current)
    }, WATCH_INTERVAL_MS)
  }

  async function look(current: Job<Target>) {
    if (job !== current || !watchActive(current.phase) || paused(current.phase)) return
    if (now() >= current.until) return finish('expired')
    const request = new AbortController()
    let seen = stamp()
    let pulse: ReturnType<typeof setTimeout> | undefined

    current.request = request

    const valid = () => {
      if (job !== current || current.request !== request || request.signal.aborted) return false
      if (jumped(seen, PULSE_MS + CLOCK_GRACE_MS)) {
        pause('sleep')

        return false
      }

      return now() < current.until
    }
    const beat = () => {
      pulse = setTimeout(() => {
        if (!valid()) return
        seen = stamp()
        beat()
      }, PULSE_MS)
    }

    beat()
    try {
      const reply = await read(current.target, request.signal).catch((): WatchRead => ({
        kind: 'unavailable',
      }))

      if (!valid()) return
      if (reply.kind === 'closed') return finish('closed')
      if (reply.kind === 'busy') return
      if (reply.kind === 'unavailable') {
        if (current.previous) current.mayShare = false
        current.previous = null
        if (current.phase !== 'unavailable') {
          current.phase = 'unavailable'
          publish(current)
        }

        return
      }
      if (reply.kind !== 'text') return
      if (current.place === undefined) current.place = reply.place ?? null
      if (current.place !== (reply.place ?? null)) {
        current.mayShare = false
        current.previous = null
        if (current.phase !== 'unavailable') {
          current.phase = 'unavailable'
          publish(current)
        }

        return
      }
      const before = current.previous

      if (reply.secret) current.mayShare = false
      current.previous = count(reply.lines)
      if (current.phase === 'unavailable') {
        current.phase = 'watching'
        publish(current)
      }
      if (!before) return
      const fresh = added(before, current.previous)

      if (!comparable(before, current.previous, fresh)) current.mayShare = false
      if (!fresh.length) return
      const evidence = match(current.condition, fresh)

      if (evidence === 'found') return finish('found')
      if (
        evidence !== 'uncertain' ||
        !assess ||
        current.checked ||
        !reply.place ||
        !current.mayShare ||
        fresh.some((line) => reply.localOnly?.includes(line))
      )
        return
      current.checked = true
      const found = await assess(
        current.condition,
        fresh,
        reply.place,
        request.signal,
        valid,
      ).catch(() => false)

      if (!valid() || !found) return
      const confirmation = await read(current.target, request.signal)

      if (
        valid() &&
        confirmation.kind === 'text' &&
        !confirmation.secret &&
        confirmation.place === reply.place &&
        fresh.every(
          (line) => confirmation.lines.includes(line) && !confirmation.localOnly?.includes(line),
        )
      )
        finish('found')
    } catch {
      if (valid()) current.previous = null
    } finally {
      clearTimeout(pulse)
      if (current.request === request) {
        current.request = null
        later(current)
      }
    }
  }

  function start(target: Target, condition: string, duration = WATCH_HOUR_MS) {
    if (job && watchActive(job.phase)) return false
    const current: Job<Target> = {
      target,
      condition,
      until: now() + duration,
      phase: 'watching',
      previous: null,
      mayShare: true,
      checked: false,
      request: null,
    }

    job = current
    deadline = setTimeout(() => finish('expired'), duration)
    publish(current)
    void look(current)

    return true
  }

  return {
    start,
    active: () => job !== null && watchActive(job.phase),
    stop: () => finish('stopped'),
    sleep: () => pause('sleep'),
    pause: () => pause('paused'),
    resume: () => resume('paused'),
    resumeAfterSleep: () => resume('sleep'),
    clear() {
      clearTimeout(tick)
      clearTimeout(deadline)
      job?.request?.abort()
      job = null
      changed(null)
    },
  }
}
