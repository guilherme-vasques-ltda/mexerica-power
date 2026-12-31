// Wakes again the Agents of a post whose server died before they got it (MEP-2656).
import { config } from '@/config'
import { notifyAgent } from '@/lib/agent/channel-chat'
import { getConversationBySessionId } from '@/lib/agent/db'
import { guestOf } from '@/lib/agent/db/bot-guests'
import { isChannel, postText } from '@/lib/agent/db/channels'
import { agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { readPendingUserMessages } from '@/lib/agent/pending-queue'
import { noteReplyFailed } from '@/lib/agent/reply-failed'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { logError, logEvent } from '@/lib/observability'

import { addressedAgents } from '../channel-router'

import { claimOwed, owedWakes, settleOwed, setupOwedWakes, waitMore } from './store'

import type { AgentConversation } from '@/lib/agent/db'
import type { OwedWake } from './store'

const SWEEP_MS = 5_000
const PAGE = 50
const MAX_AGAIN = 3
/** A post still not stored after this never will be. */
const STORED_WITHIN_MS = 5 * 60_000

type Channel = AgentConversation & { teamId: string }

/** Whether the Agent has the post, was told of a failure there, or is about to get to it. */
async function reached(channel: Channel, agentId: string, index: number, row: OwedWake) {
  // A guest answers in a turn of its own that leaves no run here to see: asked again, it could
  // answer twice.
  if (guestOf(channel, agentId)) return 'done'
  if ((channel.agentReadIndex?.[agentId] ?? -1) >= index) return 'done'
  if (
    channel.timelineEvents?.some(
      (event) =>
        event.kind === 'agent_reply_failed' && event.agentId === agentId && event.at >= row.at,
    )
  )
    return 'done'
  const agent = await getConversationBySessionId(agentId)

  if (!agent) return 'done'
  const queued = await readPendingUserMessages(agent.userId, agentId)

  // A queue that cannot be read now may hold it.
  if (queued === null || queued.length > 0) return 'waiting'

  return (await activeRunForSession(agent.userId, agentId)) ? 'waiting' : 'missed'
}

/** Settles the row, or leaves it due again while an Agent has not read the post. */
export async function deliverOwed(row: OwedWake): Promise<void> {
  const channel = await getConversationBySessionId(row.channelId)
  const post =
    channel &&
    (await agentMessages().findOne({
      sessionId: row.channelId,
      userId: channel.userId,
      messageId: row.postId,
    }))
  const metadata = post && parseMessageMetadata(post.metadata)

  if (!channel?.teamId || !isChannel(channel) || channel.archivedAt) {
    await settleOwed(row.channelId, row.postId)

    return
  }
  if (!metadata) {
    // Never stored: whoever sent it was not told it was, and sends it again.
    if (Date.now() - row.at.getTime() > STORED_WITHIN_MS)
      await settleOwed(row.channelId, row.postId)

    return
  }
  const present = channel.agentSessionIds ?? []
  const recipients =
    row.recipients ??
    (await addressedAgents(channel, present, { text: postText(post.parts), metadata }))
  let open = false
  let woke = false

  for (const agentId of recipients) {
    if (!present.includes(agentId)) continue
    const state = await reached(channel as Channel, agentId, post.index, row)

    if (state === 'done') continue
    if (state === 'waiting') {
      open = true
      continue
    }
    if ((row.again?.[agentId] ?? 0) >= MAX_AGAIN) {
      await noteReplyFailed(
        channel.sessionId,
        agentId,
        new Error('The Agent could not be woken for this post'),
      )
      continue
    }
    woke = true
    // Counted first: a wake that kills its server must not be tried forever.
    await owedWakes().updateOne({ _id: row._id }, { $inc: { [`again.${agentId}`]: 1 } })
    logEvent('warn', 'mexerica.owed_wakes.woken_again', {
      channel_id: channel.sessionId,
      session_id: agentId,
    })
    open =
      (await notifyAgent(
        channel as Channel,
        agentId,
        row.waits === true,
        row.signedIn && !channel.external ? metadata.sender.id : undefined,
        row.postId,
      )) || open
  }
  if (!open) await settleOwed(row.channelId, row.postId)
  else if (!woke) await waitMore(row)
}

export async function sweepOwedWakes(): Promise<void> {
  for (let done = 0; done < PAGE; done++) {
    const row = await claimOwed()

    if (!row) return
    await deliverOwed(row).catch((error: unknown) => {
      logError('mexerica.owed_wakes.failed', error, { channel_id: row.channelId })
    })
  }
}

let timer: ReturnType<typeof setInterval> | undefined

export async function startOwedWakesSweep(): Promise<void> {
  if (!config.mexericaOwedWakes.enabled || timer) return
  await setupOwedWakes()
  let busy = false

  timer = setInterval(() => {
    if (busy) return
    busy = true
    void sweepOwedWakes()
      .catch((error: unknown) => {
        logError('mexerica.owed_wakes.failed', error)
      })
      .finally(() => {
        busy = false
      })
  }, SWEEP_MS)
  timer.unref()
}

export function stopOwedWakesSweep(): void {
  clearInterval(timer)
  timer = undefined
}
