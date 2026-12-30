// MEP-1768: what each run of a `news` automation came to, and the unread mark its fire left out of a
// Bot's chat. Telling is the default: only a run that said "no news" leaves the chat as it was.
import { ObjectId } from 'mongodb'

import { postedSince } from '@/lib/agent/channel-unanswered'
import { bumpConversationActivity } from '@/lib/agent/db/read-state'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { logError } from '@/lib/observability'
import { recordTrialCheck, recordTrialOutcome } from '@/mexerica/scheduled-gate/trial/record'

import { newsFires } from './fires'
import { MAX_NEWS_RUNS } from './mode'

import type { NewsFire } from './fires'
import type { NewsRun, NewsRunResult } from './mode'
import type { ConversationTriggerRunKind } from '@/lib/agent/conversation-trigger-run'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

export function openDeliveryNewsRun(
  trigger: AgentTrigger,
  id: string,
  kind?: ConversationTriggerRunKind,
  scheduledFor?: Date,
): Promise<void> {
  return openNewsRun(
    trigger,
    { id, at: scheduledFor ?? new Date(), ...(kind ? { kind } : {}) },
    kind === 'scheduled' ? scheduledFor : undefined,
  )
}

/** One entry per fire, however often it is delivered. Never throws: the run matters more. */
export async function openNewsRun(
  trigger: AgentTrigger,
  run: NewsRun,
  observationAt?: Date,
): Promise<void> {
  if (trigger.notifyMode !== 'news') return
  await agentTriggers()
    .updateOne(
      { _id: trigger._id, 'newsRuns.id': { $ne: run.id } },
      { $push: { newsRuns: { $each: [run], $slice: -MAX_NEWS_RUNS } } },
    )
    .catch((error: unknown) => {
      logError('mexerica.news_only.run_open_failed', error, {
        trigger_id: trigger._id?.toHexString(),
      })
    })
  if (trigger.savingsTrial && observationAt) await recordTrialCheck(trigger, run.id, observationAt)
}

async function closeRun(fire: NewsFire, result: NewsRunResult, reason?: string) {
  await agentTriggers().updateOne(
    { _id: new ObjectId(fire.triggerId), 'newsRuns.id': fire.messageId },
    {
      $set: {
        'newsRuns.$.result': result,
        ...(reason ? { 'newsRuns.$.reason': reason } : {}),
      },
    },
  )
}

/** Whether the Bot spoke in the chat after the fire. */
async function spoke(channelId: string, agentSessionId: string, fireId: string) {
  const channel = await agentConversations().findOne({ sessionId: channelId })
  const fire =
    channel &&
    (await agentMessages().findOne(
      { sessionId: channelId, userId: channel.userId, messageId: fireId },
      { projection: { index: 1 } },
    ))

  return {
    channel,
    posted: Boolean(
      channel && fire && (await postedSince(channel, agentSessionId, fire.index + 1)),
    ),
  }
}

/**
 * A turn that these messages started ended: `noNews` is what its agent said, `ranToEnd` whether it
 * finished on its own and `failed` whether it broke. A run that is none of these keeps no result.
 */
export async function settleNewsRuns(
  agentSessionId: string,
  messages: readonly { id: string; metadata?: unknown }[],
  end: { noNews?: string; ranToEnd?: boolean; failed?: boolean },
): Promise<void> {
  try {
    for (const fire of await newsFires(messages)) {
      const chat = fire.channelId
        ? await spoke(fire.channelId, agentSessionId, fire.messageId)
        : undefined
      const quiet = end.noNews !== undefined && !chat?.posted

      // Told before it is recorded as told. Its own post already marked the chat unread.
      if (chat?.channel && !quiet && !chat.posted)
        await bumpConversationActivity(chat.channel.sessionId, chat.channel.userId)
      if (quiet) await closeRun(fire, 'no-news', end.noNews)
      else if (end.failed) await closeRun(fire, 'failed')
      else if (end.ranToEnd) await closeRun(fire, 'news')
      if (fire.trial) {
        const outcome =
          messages.length === 1 && !fire.channelId && end.ranToEnd && !end.failed
            ? quiet
              ? 'quiet'
              : 'news'
            : 'inconclusive'

        await recordTrialOutcome(fire.triggerId, fire.messageId, outcome)
      }
    }
  } catch (error) {
    logError('mexerica.news_only.settle_failed', error, { session_id: agentSessionId })
  }
}
