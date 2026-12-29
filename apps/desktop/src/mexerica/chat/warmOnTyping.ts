import { api } from '../../api'

import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'
import type { ModelSession } from '../../components/agent/panel/useSessionConfig'

/** Shorter than the 30 idle minutes an agent stays up, so a chat is asked about while it may sleep. */
const EVERY_MS = 10 * 60_000
const askedAt = new Map<string, number>()

/** A sent message starts the agent itself, so typing the next one has nothing to start. */
export function noteAgentAwake(sessionId: string): void {
  askedAt.set(sessionId, Date.now())
}

/**
 * The person started to write in a chat: its agent, asleep in an old one, starts before Send.
 * Only on a person's computer: a Box bills while it is used. Not on one above its memory limit,
 * which starts nothing it can avoid. Nothing of the text is sent.
 */
export function warmOnTyping(
  session: ModelSession | undefined,
  control: RuntimeControl | undefined,
  memoryBlocked = false,
): void {
  const local = control?.options?.find((option) => option.id === control.value?.id)?.local

  if (!session || !local?.online || local.box || memoryBlocked) return
  if (Date.now() - (askedAt.get(session.sessionId) ?? -Infinity) < EVERY_MS) return
  noteAgentAwake(session.sessionId)
  // Only a head start: when it fails, the message starts the agent as before.
  void api.agentGetSessionConfig(session.sessionId, session.teamId, true).catch(() => {})
}
