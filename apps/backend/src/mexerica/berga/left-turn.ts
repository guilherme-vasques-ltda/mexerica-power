// A turn whose server or computer was lost says nothing when it ends. Its chat still has it on
// record as running: that is how what it put outside is known to be uncertain.
import { randomUUID } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { hasActiveAgentRunForSession } from '@/lib/agent/run-admission'
import { logError } from '@/lib/observability'

import { endedWell } from '../trigger-good-run'

import { noteCutShort } from './run-crash'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { ClaudeCodeAutonomousUpdate } from '@/lib/claude-code-preview/autonomous-session-observer'
import type { SentAction } from './sent-once'

type Task = { userId: string; teamId: string; sessionId: string }

/** This process: a server that comes back after dying is another. */
export const SERVER = randomUUID()

const ON_RECORD = {
  $or: [
    { 'claudeCodePreviewContext.activeTurnKey': { $exists: true } },
    { 'claudeCodePreviewContext.handedOffTurnKey': { $exists: true } },
  ],
}
const PROJECTION = { sessionId: 1, claudeCodePreviewContext: 1, mexericaLastTurn: 1 }

/** Until when what this chat did is settled: a turn that ended by itself told its work. */
const settledUntil = ({ mexericaLastTurn: last }: AgentConversation) =>
  last?.ended === 'normal' ? new Date(last.at) : new Date(0)

/** A turn is about to start: one still on record before it never ended. */
export async function noteLeftTurn(task: Task, turnKey: string): Promise<void> {
  const { sessionId, teamId, userId } = task
  const chat = await agentConversations().findOne(
    { sessionId, teamId, userId, ...ON_RECORD },
    { projection: PROJECTION },
  )
  const { activeTurnKey, handedOffTurnKey } = chat?.claudeCodePreviewContext ?? {}

  // The same turn goes on after an approval.
  if (!chat || (activeTurnKey ?? handedOffTurnKey) === turnKey) return
  await noteCutShort(task, settledUntil(chat))
}

/**
 * The answer to a payment dies with its server, so that a turn which outlived it ends well without
 * knowing. Its own end may be on record already: only what went out before it began is settled.
 */
async function notePaidElsewhere(task: Task): Promise<void> {
  const chat = await agentConversations().findOne(task, { projection: PROJECTION })
  const last = chat?.mexericaLastTurn

  await noteCutShort(task, last?.ended === 'normal' ? new Date(last.startedAt) : undefined, {
    'row.kind': 'pay',
    'row.server': { $ne: SERVER },
  })
}

type Update = (update: ClaudeCodeAutonomousUpdate) => void | Promise<void>

/**
 * A turn another server left, or that the runtime started by itself, was lost or did not end well
 * by the runtime's own word. A turn the runtime started and ended without one is only quiet. Of one
 * carried to a good end, only its payments are in doubt.
 */
export const withLostTurns =
  (handle: Update): Update =>
  async (update) => {
    const { conversationId: sessionId, conversationOwnerUserId: userId, teamId } = update
    const { kind } = update.update
    const carried = Boolean(update.handedOffTurnKey ?? update.handoffAdoptionId)
    const well = kind === 'complete' && endedWell(update.update.runtimeSnapshot?.lastOutcome)
    const note = well ? notePaidElsewhere : noteCutShort
    const noted =
      (kind === 'interrupted' || (kind === 'complete' && carried)) &&
      note({ userId, teamId, sessionId }).catch((error: unknown) => {
        logError('berga.dispatch.lost_turn_record_failed', error, { session_id: sessionId })
      })

    await handle(update)
    await noted
  }

/** Since when this chat is in the turn it is in: the end of the one before, or its beginning. */
export async function turnSince(userId: string, sessionId: string): Promise<Date | undefined> {
  const chat = await agentConversations().findOne({ sessionId, userId }, { projection: PROJECTION })

  return chat ? new Date(chat.mexericaLastTurn?.at ?? 0) : undefined
}

/**
 * Whether a chat this call went through left its turn open, so that nobody was told what came of
 * it. So is a call that left through another server and was not answered, however well the turn
 * ended. In the caller's own `line` a running turn is the usual: there it only counts for money,
 * when its server died (an orderly restart hands the turn on, off `activeTurnKey`) and it was not
 * the one that paid and was told.
 */
export async function leftOpen(userId: string, one: SentAction, line: string[]): Promise<boolean> {
  if (one.told === false && one.server !== SERVER) return true
  const chats = await agentConversations()
    .find({ sessionId: { $in: one.line ?? [] }, userId }, { projection: PROJECTION })
    .toArray()
  const pays = one.kind === 'pay'
  const elsewhere = pays && one.server !== SERVER

  for (const chat of chats) {
    if (settledUntil(chat) > one.at) continue
    const { activeTurnKey, handedOffTurnKey } = chat.claudeCodePreviewContext ?? {}
    const paid = chat.sessionId === one.line?.[0]

    if (line.includes(chat.sessionId)) {
      if (elsewhere && activeTurnKey && !(paid && one.told)) return true
      continue
    }
    // A turn the runtime started by itself is on no record.
    if (elsewhere && paid) return true
    if (!activeTurnKey && !handedOffTurnKey) continue
    // Who paid may have told it before its turn ends; a chat in between has not been told.
    if (pays && !paid) return true
    if (!(await hasActiveAgentRunForSession(userId, chat.sessionId))) return true
  }

  return false
}
