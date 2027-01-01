// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { WatchPhase } from '../../../../../../../packages/skyberga/src/watch.ts'

export const WATCH_INTERVAL_MS = 5_000
export const WATCH_HOUR_MS = 60 * 60_000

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
  ) => Promise<boolean>
  changed: (state: { phase: WatchPhase; until: number } | null) => void
  now?: () => number
}

const active = (phase: WatchPhase) =>
  phase === 'watching' || phase === 'paused' || phase === 'unavailable'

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
}: Options<Target>) {
  let job: Job<Target> | null = null
  let tick: ReturnType<typeof setTimeout> | undefined
  let deadline: ReturnType<typeof setTimeout> | undefined

  function publish(current: Job<Target>) {
    changed({ phase: current.phase, until: current.until })
  }

  function finish(phase: WatchPhase) {
    if (!job || !active(job.phase)) return
    clearTimeout(tick)
    clearTimeout(deadline)
    job.request?.abort()
    job.request = null
    job.previous = null
    job.phase = phase
    publish(job)
  }

  function later(current: Job<Target>) {
    clearTimeout(tick)
    tick = setTimeout(() => void look(current), WATCH_INTERVAL_MS)
  }

  async function look(current: Job<Target>) {
    if (job !== current || !active(current.phase) || current.phase === 'paused') return
    if (now() >= current.until) return finish('expired')
    const request = new AbortController()

    current.request = request

    const valid = () =>
      job === current &&
      current.request === request &&
      !request.signal.aborted &&
      now() < current.until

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
      const found = await assess(current.condition, fresh, reply.place, request.signal).catch(
        () => false,
      )

      if (!found || !valid()) return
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
      if (current.request === request) {
        current.request = null
        later(current)
      }
    }
  }

  function start(target: Target, condition: string, duration = WATCH_HOUR_MS) {
    if (job && active(job.phase)) return false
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
    active: () => job !== null && active(job.phase),
    stop: () => finish('stopped'),
    sleep: () => finish('sleep'),
    pause() {
      if (!job || !active(job.phase) || job.phase === 'paused') return
      clearTimeout(tick)
      job.request?.abort()
      job.request = null
      job.previous = null
      job.phase = 'paused'
      publish(job)
    },
    resume() {
      if (job?.phase !== 'paused') return
      job.phase = 'watching'
      publish(job)
      void look(job)
    },
    clear() {
      clearTimeout(tick)
      clearTimeout(deadline)
      job?.request?.abort()
      job = null
      changed(null)
    },
  }
}
