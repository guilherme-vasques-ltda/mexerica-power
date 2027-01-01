// What a computer sent as the connection dropped may never arrive. It numbers each piece of an
// answer; saying the last one received gets exactly what came after it, once.

export type Received = { n: number; run: string }

const META = 'ai.mexerica/output'
/** Enough for every session of a busy server; the oldest to speak goes first. */
const MAX_SESSIONS = 20_000
const received = new Map<string, Received>()
const incomplete = new Set<string>()
/** Sessions whose Agent went idle: what comes next belongs to another turn. */
const ended = new Set<string>()

export const lastReceived = (sessionId: string): Received | undefined => received.get(sessionId)

/**
 * False for a piece that already arrived. One without a number, from an older app, always passes.
 * `onTurn` gets the place just before the first piece of each turn heard here.
 */
export function newOutput(
  params: unknown,
  onTurn?: (sessionId: string, before: Received) => unknown,
): boolean {
  const {
    _meta: meta,
    sessionId,
    update,
  } = (params ?? {}) as {
    _meta?: Record<string, (Partial<Received> & { gap?: boolean }) | undefined>
    sessionId?: string
    update?: { sessionUpdate?: string; snapshot?: { state?: string } }
  }
  const { gap, n, run } = meta?.[META] ?? {}

  if (!sessionId || typeof n !== 'number' || typeof run !== 'string') return true
  const last = received.get(sessionId)

  if (last?.run === run && n <= last.n) return false
  if (!last || last.run !== run || ended.delete(sessionId)) onTurn?.(sessionId, { n: n - 1, run })
  if (update?.sessionUpdate === 'runtime_state' && update.snapshot?.state === 'idle')
    ended.add(sessionId)
  if (gap) incomplete.add(sessionId)
  received.delete(sessionId)
  received.set(sessionId, { n, run })
  for (const oldest of received.keys()) {
    if (received.size <= MAX_SESSIONS) break
    received.delete(oldest)
    incomplete.delete(oldest)
    ended.delete(oldest)
  }

  return true
}

/** For a session this server held until now: another one's would hear again what was already saved. */
export const receivedMeta = (sessionId: string): Record<string, unknown> => ({
  'ai.mexerica/outputReceived': received.get(sessionId) ?? {},
})

/** Whether part of the answer was lost for good since the last time this was asked. */
export const outputIncomplete = (sessionId: string): boolean => incomplete.delete(sessionId)
