/** A short-lived receipt of discovery omissions in one conversation, scoped to its current actor. */
import { McpListError } from '@/lib/mcp/list-errors'

type Scope = { teamId: string; userId: string; sessionId: string }
export type DiscoveryState = 'temporary' | 'offered' | 'unconfirmed' | 'refused'
type Pending = { revision: string; expiresAt: number }
type ConversationDiscovery = { generation: number; pending: Map<string, Pending> }
type Attempt = { key: string; generation: number }

const TTL_MS = 60_000
const MAX_CONVERSATIONS = 128
const MAX_PENDING = 32
const TEMPORARY_HTTP = new Set([408, 429, 500, 502, 503, 504])
const TEMPORARY_TRANSPORT = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN'])

export function temporaryDeclarationFailure(error: unknown): boolean {
  if (error instanceof McpListError)
    return error.httpStatus !== undefined && TEMPORARY_HTTP.has(error.httpStatus)
  if (!error || typeof error !== 'object') return false
  const { name, code, cause } = error as {
    name?: string
    code?: string
    cause?: { name?: string; code?: string }
  }

  return (
    name === 'TimeoutError' ||
    cause?.name === 'TimeoutError' ||
    TEMPORARY_TRANSPORT.has(code ?? '') ||
    TEMPORARY_TRANSPORT.has(cause?.code ?? '')
  )
}

export function createDiscoveryRecovery(now = Date.now) {
  const scopes = new Map<string, ConversationDiscovery>()
  let sequence = 0

  function pending(attempt: Attempt) {
    const scope = scopes.get(attempt.key)

    if (scope?.generation !== attempt.generation) return
    const at = now()

    for (const [id, failure] of scope.pending) if (failure.expiresAt <= at) scope.pending.delete(id)

    return scope.pending
  }

  return {
    begin({ teamId, userId, sessionId }: Scope): Attempt {
      const key = JSON.stringify([teamId, userId, sessionId])
      const tracked = scopes.get(key)?.pending ?? new Map<string, Pending>()
      const generation = ++sequence

      scopes.delete(key)
      scopes.set(key, { pending: tracked, generation })
      if (scopes.size > MAX_CONVERSATIONS) {
        const oldest = scopes.keys().next().value

        if (oldest !== undefined) scopes.delete(oldest)
      }

      return { key, generation }
    },
    needsConfirmation(attempt: Attempt, states: ReadonlyMap<string, DiscoveryState>) {
      const tracked = pending(attempt)

      return Boolean(tracked && [...tracked.keys()].some((id) => states.get(id) === 'offered'))
    },
    finish(
      attempt: Attempt,
      selected: ReadonlyMap<string, string>,
      states: ReadonlyMap<string, DiscoveryState>,
    ): string[] {
      const tracked = pending(attempt)

      if (!tracked) return []
      const recovered: string[] = []

      for (const [id, failure] of tracked) {
        const state = states.get(id)

        if (failure.revision !== selected.get(id) || state === 'refused') tracked.delete(id)
        else if (state === 'offered') {
          recovered.push(id)
          tracked.delete(id)
        }
      }
      for (const [id, state] of states) {
        const revision = selected.get(id)

        if (state === 'temporary' && revision && (tracked.has(id) || tracked.size < MAX_PENDING))
          tracked.set(id, { revision, expiresAt: now() + TTL_MS })
      }

      return recovered
    },
  }
}

export const discoveryRecovery = createDiscoveryRecovery()
