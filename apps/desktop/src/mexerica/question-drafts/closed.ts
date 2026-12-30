// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { accountLeft, accountScoped } from '../../app/accountStorage.ts'
import { answerStillSending } from '../../views/inbox/unsentAnswers.ts'

import { keptSnapshot, removeClosedKept } from './kept.ts'

import type { AgentConversation } from '../../api/agent-types.ts'

type Lookup = (sessionId: string) => Promise<AgentConversation>
type Snapshot = NonNullable<ReturnType<typeof keptSnapshot>>

function draftAddress(key: string, scope: string, kind: 'words' | 'files') {
  if (!key.endsWith(scope)) return
  try {
    const decoded: unknown = JSON.parse(key.slice(0, -scope.length))

    if (!Array.isArray(decoded)) return
    const [team, session, heldAs] = kind === 'words' ? decoded : decoded.slice(1)

    if (typeof team !== 'string' || typeof session !== 'string' || typeof heldAs !== 'string')
      return
    const topic = `mexerica-topic:${session}:`

    return {
      team,
      session,
      heldAs,
      id: heldAs.startsWith(topic) ? heldAs.slice(topic.length) : heldAs,
    }
  } catch {
    return
  }
}

export async function pruneClosedDrafts(
  snapshot: Snapshot,
  teamId: string,
  pending: readonly AgentConversation[],
  lookup: Lookup,
  signal: AbortSignal,
) {
  const current = () =>
    !signal.aborted &&
    !accountLeft() &&
    accountScoped('') === snapshot.scope &&
    navigator.onLine !== false

  if (!current()) return
  const listed = new Map(pending.map((conversation) => [conversation.sessionId, conversation]))
  const confirmations = new Map<string, AgentConversation | undefined>()
  const missing: Array<{
    kind: 'words' | 'files'
    key: string
    id: string
    session: string
    heldAs: string
  }> = []

  const awaiting = (id: string, session: string, heldAs: string) =>
    answerStillSending(heldAs) || answerStillSending(`mexerica-topic:${session}:${id}`)

  const confirm = async (session: string) => {
    const row = listed.get(session)

    if (row?.openAnswerRequestIds !== undefined) return row
    if (!confirmations.has(session))
      confirmations.set(session, await lookup(session).catch(() => undefined))

    return confirmations.get(session)
  }

  for (const kind of ['words', 'files'] as const)
    for (const key of Object.keys(snapshot.store[kind])) {
      const draft = draftAddress(key, snapshot.scope, kind)

      if (!draft || draft.team !== teamId) continue
      const { id, session, heldAs } = draft

      if (!current()) return
      if (awaiting(id, session, heldAs)) continue
      const row = listed.get(session)

      if (row?.inputRequests?.some((request) => request.id === id && request.status === 'open'))
        continue
      const confirmed = await confirm(session)

      if (
        confirmed?.teamId === teamId &&
        confirmed.sessionId === session &&
        !confirmed.readOnly &&
        Array.isArray(confirmed.openAnswerRequestIds) &&
        confirmed.openAnswerRequestIds.every((open) => typeof open === 'string') &&
        !confirmed.openAnswerRequestIds.includes(id)
      )
        missing.push({ kind, key, ...draft })
    }

  if (!current()) return
  const closed = { words: new Set<string>(), files: new Set<string>() }

  for (const { kind, key, id, session, heldAs } of missing)
    if (!awaiting(id, session, heldAs)) closed[kind].add(key)
  removeClosedKept(snapshot, closed)
}
