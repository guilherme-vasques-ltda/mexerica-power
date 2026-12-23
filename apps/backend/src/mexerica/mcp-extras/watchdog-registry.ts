import type { TurnWatchdog } from '@/mexerica/turn-guards/turn-watchdog'

type RegisteredWatchdog = {
  watchdog: TurnWatchdog
  releases: Set<() => void>
}

const activeWatchdogs = new Map<string, Set<RegisteredWatchdog>>()
const remoteWaits = new Map<string, () => void>()

const scopeKey = (teamId: string, conversationId: string) => `${teamId}:${conversationId}`

export function registerConversationWatchdog(
  teamId: string,
  conversationId: string,
  watchdog: TurnWatchdog,
): () => void {
  const key = scopeKey(teamId, conversationId)
  const entry: RegisteredWatchdog = { watchdog, releases: new Set() }
  let set = activeWatchdogs.get(key)

  if (!set) {
    set = new Set()
    activeWatchdogs.set(key, set)
  }
  set.add(entry)

  return () => {
    for (const release of entry.releases) release()
    entry.releases.clear()
    const current = activeWatchdogs.get(key)

    if (!current) return
    current.delete(entry)
    if (current.size === 0) activeWatchdogs.delete(key)
  }
}

/** Whether any prompt of the conversation is waiting on a person: its approvals, questions and forms. */
export function conversationWaitsOnHuman(teamId: string, conversationId: string): boolean {
  for (const entry of activeWatchdogs.get(scopeKey(teamId, conversationId)) ?? [])
    if (entry.watchdog.status().waitingOnHuman) return true

  return false
}

export function holdConversationWatchdog(teamId: string, conversationId: string): () => void {
  const entries = [...(activeWatchdogs.get(scopeKey(teamId, conversationId)) ?? [])]
  const releases: (() => void)[] = []

  for (const entry of entries) {
    const release = entry.watchdog.humanWait()
    const wrapped = () => {
      entry.releases.delete(wrapped)
      release()
    }

    entry.releases.add(wrapped)
    releases.push(wrapped)
  }

  return () => {
    for (const release of releases) release()
  }
}

export function observeElicitationTurnFrame(
  teamId: string,
  conversationId: string,
  frame: Record<string, unknown>,
): void {
  if (frame.type !== 'mcp-elicitation-state' || typeof frame.elicitationId !== 'string') return
  const key = `${scopeKey(teamId, conversationId)}:${frame.elicitationId}`

  if (frame.state === 'pending') {
    if (!remoteWaits.has(key)) {
      remoteWaits.set(key, holdConversationWatchdog(teamId, conversationId))
    }

    return
  }
  if (frame.state === 'resolved') {
    const release = remoteWaits.get(key)

    if (release) {
      remoteWaits.delete(key)
      release()
    }
  }
}

/** Registers each turn watchdog of one conversation, as `PromptSessionContext.onWatchdog`. */
export const conversationWatchdogs =
  (scope: { teamId: string; conversationId: string }) => (watchdog: TurnWatchdog) =>
    registerConversationWatchdog(scope.teamId, scope.conversationId, watchdog)
