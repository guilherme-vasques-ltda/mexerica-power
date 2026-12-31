// What a computer sent as the connection dropped may never arrive. It numbers each piece of an
// answer; saying the last one received gets exactly what came after it, once.

type Received = { n: number; run: string }

const META = 'ai.mexerica/output'
/** Enough for every session of a busy server; the oldest to speak goes first. */
const MAX_SESSIONS = 20_000
const received = new Map<string, Received>()
const incomplete = new Set<string>()

/** False for a piece that already arrived. One without a number, from an older app, always passes. */
export function newOutput(params: unknown): boolean {
  const { _meta: meta, sessionId } = (params ?? {}) as {
    _meta?: Record<string, (Partial<Received> & { gap?: boolean }) | undefined>
    sessionId?: string
  }
  const { gap, n, run } = meta?.[META] ?? {}

  if (!sessionId || typeof n !== 'number' || typeof run !== 'string') return true
  const last = received.get(sessionId)

  if (last?.run === run && n <= last.n) return false
  if (gap) incomplete.add(sessionId)
  received.delete(sessionId)
  received.set(sessionId, { n, run })
  for (const oldest of received.keys()) {
    if (received.size <= MAX_SESSIONS) break
    received.delete(oldest)
    incomplete.delete(oldest)
  }

  return true
}

/** For a session this server held until now: another one's would hear again what was already saved. */
export function receivedMeta(sessionId: string): Record<string, unknown> | undefined {
  const last = received.get(sessionId)

  return last && { 'ai.mexerica/outputReceived': last }
}

/** Whether part of the answer was lost for good since the last time this was asked. */
export const outputIncomplete = (sessionId: string): boolean => incomplete.delete(sessionId)
