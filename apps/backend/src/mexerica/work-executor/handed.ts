import { agentConversations, getConversationBySessionId } from '@/lib/agent/db'
import { stopReasonOf } from '@/mexerica/trigger-good-run'

import { reportedModels } from './reported'
import { listed, logRecordFailure, recordLastTurn } from './turn'

import type { TurnEnding } from './contract'
import type { OpenAbSessionUpdate } from '@/lib/claude-code-preview/openab-acp-client'

type Session = {
  conversationId: string
  teamId: string
  turnKey?: string
  activeTurn?: unknown
}

type Reattached = { reattached?: Promise<boolean>; innerSessionLost?: boolean }

const writes = new WeakMap<Session, Promise<void>>()

// One at a time per session, so the end never overtakes the models reported before it.
function inOrder(session: Session, write: () => Promise<void>): Promise<void> {
  const next = (writes.get(session) ?? Promise.resolve())
    .then(write)
    .catch(logRecordFailure({ sessionId: session.conversationId, teamId: session.teamId }))

  writes.set(session, next)

  return next
}

const filterOf = ({ conversationId, teamId }: Session, key: string) => ({
  sessionId: conversationId,
  teamId,
  'mexericaHandedTurn.key': key,
})

/** What a session that carries a handed-over turn reports: its models, and how it ended. */
export function followHandedTurn(session: Session, update: OpenAbSessionUpdate): void {
  const key = session.turnKey

  if (!key || session.activeTurn) return
  if (update.kind === 'agent' && update.update.kind === 'turn-usage') {
    const reported = reportedModels(update.update.usage, update.update.quota)

    if (!reported.models.length && !reported.unconfirmed) return
    void inOrder(session, async () => {
      await agentConversations().updateOne(filterOf(session, key), {
        $addToSet: { 'mexericaHandedTurn.models': { $each: reported.models } },
        ...(reported.source === 'configured'
          ? { $set: { 'mexericaHandedTurn.configured': true as const } }
          : {}),
      })
    })

    return
  }
  const ended = endingOf(update)

  if (ended) void inOrder(session, () => endHandedTurn(session, key, ended))
}

/** The session could not get back to its turn: cut short, unless a later run sees it end. */
export function loseHandedTurn(session: Session): void {
  const key = session.turnKey

  if (key) void inOrder(session, () => endHandedTurn(session, key, 'interrupted', true))
}

/** After a reattach: the agent gone, or every try spent, loses the turn. Another holder does not. */
export function loseHandedTurnAfter(session: Session & Reattached): void {
  void session.reattached?.then(
    () => {
      if (session.innerSessionLost) loseHandedTurn(session)
    },
    () => {
      loseHandedTurn(session)
    },
  )
}

async function endHandedTurn(session: Session, key: string, ended: TurnEnding, keep = false) {
  const conversation = await getConversationBySessionId(session.conversationId)
  const handed = conversation?.mexericaHandedTurn

  if (handed?.key !== key) return
  await recordLastTurn(
    {
      sessionId: session.conversationId,
      teamId: session.teamId,
      userId: conversation!.userId,
      startedAt: new Date(handed.startedAt),
      ...(handed.runtimeId ? { runtimeId: handed.runtimeId } : {}),
    },
    ended,
    listed(handed.models),
    new Date(),
    handed.configured ? 'configured' : 'responded',
  )
  if (keep) return
  await agentConversations().updateOne(filterOf(session, key), {
    $unset: { mexericaHandedTurn: '' },
  })
}

function endingOf(update: OpenAbSessionUpdate): TurnEnding | undefined {
  if (update.kind === 'complete') {
    const outcome = update.runtimeSnapshot?.lastOutcome

    if ((outcome as { error?: unknown } | null | undefined)?.error) return 'failed'
    const reason = stopReasonOf(outcome)

    return !reason || reason === 'end_turn' ? 'normal' : 'interrupted'
  }
  if (update.kind !== 'interrupted') return undefined
  const phase = update.runtimeSnapshot?.phase

  return update.message || phase === 'failed' || phase === 'resume_failed'
    ? 'failed'
    : 'interrupted'
}
