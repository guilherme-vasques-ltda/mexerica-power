// What the server's turn guards said about a running turn, per stream: the bot
// repeating one action, or a tool running with no output. Live only: nothing
// here is saved, and a new turn has a new stream.

export const TURN_GUARD_FRAME = 'atlas-turn-guard'

export type TurnGuardState = {
  repeat?: { count: number; toolCallId: string }
  organizeSteps?: true
  /** The turn stopped for good and waits for a person to decide (MEP-1574). */
  paused?: { pauseId: string }
  /** When the running tool went quiet (epoch ms); unset while it reports. */
  quietSince?: number
}

const MAX_STREAMS = 32
const states = new Map<string, TurnGuardState>()
const listeners = new Set<() => void>()

function publish(streamId: string, next: TurnGuardState) {
  states.delete(streamId)
  states.set(streamId, next)
  for (const oldest of states.keys()) {
    if (states.size <= MAX_STREAMS) break
    states.delete(oldest)
  }
  for (const listener of listeners) listener()
}

/** Takes an `atlas-turn-guard` frame; false for any other frame. */
export function handleTurnGuardFrame(streamId: string, sse: Record<string, unknown>): boolean {
  if (sse.type !== TURN_GUARD_FRAME) return false
  const current = states.get(streamId) ?? {}

  if (
    sse.guard === 'repeat' &&
    typeof sse.count === 'number' &&
    Number.isFinite(sse.count) &&
    typeof sse.toolCallId === 'string'
  )
    publish(streamId, { ...current, repeat: { count: sse.count, toolCallId: sse.toolCallId } })
  else if (sse.guard === 'paused' && typeof sse.pauseId === 'string')
    publish(streamId, { ...current, paused: { pauseId: sse.pauseId } })
  else if (sse.guard === 'organize-steps' && !current.organizeSteps)
    publish(streamId, { ...current, organizeSteps: true })
  else if (sse.guard === 'quiet' && typeof sse.quiet === 'boolean') {
    const { quietSince: _, ...rest } = current

    publish(
      streamId,
      sse.quiet && typeof sse.since === 'number' ? { ...rest, quietSince: sse.since } : rest,
    )
  }

  return true
}

export function turnGuardState(streamId: string | null | undefined): TurnGuardState | undefined {
  return streamId ? states.get(streamId) : undefined
}

export function subscribeTurnGuards(listener: () => void): () => void {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function quietMinutes(since: number, now: number): number {
  return Math.max(1, Math.floor((now - since) / 60_000))
}

export function resetTurnGuardsForTest(): void {
  states.clear()
}
