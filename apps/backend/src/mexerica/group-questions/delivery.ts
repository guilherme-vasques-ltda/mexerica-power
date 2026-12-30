// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { hasChannelPost, postChannelMessage } from '@/lib/agent/channel-chat'
import { getConversationBySessionId } from '@/lib/agent/db'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { reminders } from '@/lib/agent/reminders'
import { logError } from '@/lib/observability'

import { groupTarget, questionEnabled, questionRoomGuard } from './schedule'

import type { Reminder } from '@/lib/agent/reminders'

const LEASE_MS = 2 * 60_000
const MAX_AGE_MS = 60 * 60_000
const MAX_ATTEMPTS = 5

export const groupQuestionMessageId = (row: Reminder) => 'group-question-' + row._id.toHexString()

async function deliver(row: Reminder, now: Date): Promise<string | undefined> {
  if (!row.groupQuestion) return 'group_changed'
  const id = groupQuestionMessageId(row)
  const previousChat = await getConversationBySessionId(row.sessionId)

  if (
    previousChat?.teamId === row.teamId &&
    (await hasChannelPost(row.sessionId, previousChat.userId, id))
  )
    return

  if (+now - +row.dueAt > MAX_AGE_MS) return 'expired'
  if (row.attempts > MAX_ATTEMPTS) return 'delivery_failed'
  const target = await groupTarget(row, row.groupQuestion.agentId, row.groupQuestion)

  if (typeof target === 'string') return target
  const metadata = await createMessageMetadata(row.userId, 'nuphos')

  await postChannelMessage(target.chat, {
    id,
    text: row.text,
    metadata: { ...metadata, botMentions: [{ id: target.agent.sessionId, mode: 'wake' }] },
    deferWake: true,
    requireConversation: questionRoomGuard(row, target.chat, row.groupQuestion),
  })
  if (!(await hasChannelPost(row.sessionId, target.chat.userId, id))) return 'group_changed'
}

export async function deliverGroupQuestions(now: Date): Promise<number> {
  if (!questionEnabled()) return 0
  let handled = 0

  for (;;) {
    const row = await reminders().findOneAndUpdate(
      { status: 'pending', 'groupQuestion.retryAt': { $lte: now } },
      { $set: { 'groupQuestion.retryAt': new Date(+now + LEASE_MS) }, $inc: { attempts: 1 } },
      { sort: { 'groupQuestion.retryAt': 1 }, returnDocument: 'after' },
    )

    if (!row) return handled
    handled += 1
    try {
      const problem = await deliver(row, now)

      await reminders().updateOne(
        { _id: row._id, status: 'pending', attempts: row.attempts },
        problem
          ? { $set: { status: 'failed', failedAt: now, noticedAt: now, failureReason: problem } }
          : { $set: { status: 'delivered', ackedAt: now } },
      )
    } catch (error) {
      logError('mexerica.group_question.delivery_failed', error, { session_id: row.sessionId })
    }
  }
}
