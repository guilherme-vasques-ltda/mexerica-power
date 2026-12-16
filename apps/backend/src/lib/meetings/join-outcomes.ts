// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { DEFAULT_MAX_DURATION_SECONDS } from '@/config/meetings'
import { agentConversations } from '@/lib/agent/db/shared'
import { logEvent } from '@/lib/observability'

import { findMeetingBotByBotId, resolveMeetingBotCredentials } from './bot-store'
import { leaveMeeting, logMeetingBotFailure, meetingBotStatus } from './recall'

import type { AgentConversation } from '@/lib/agent/db'

// One outcome per meeting bot sent: request_failed and fatal are logged where they happen, and
// these are the rest, joined, failed_before_join and join_timeout.

/** Which product a meeting link is for, so a bot sent to the wrong one shows without its link. */
export function meetingPlatform(url: string): string {
  const host = URL.parse(url)?.hostname ?? ''
  const platforms: [string, RegExp][] = [
    ['google_meet', /(^|\.)meet\.google\.com$/],
    ['zoom', /(^|\.)zoom\.(us|com)$/],
    ['teams', /(^|\.)teams\.(microsoft|live)\.com$/],
    ['webex', /(^|\.)webex\.com$/],
  ]

  return platforms.find(([, pattern]) => pattern.test(host))?.[0] ?? 'other'
}

/** A bot that is not in its call this long after it was sent never got in. */
export const JOIN_TIMEOUT_MS = 30 * 60_000

/**
 * Logs each bot sent between `JOIN_TIMEOUT_MS` and one `windowMs` earlier that has not ended and,
 * by Recall's own account, never got into its call. Asking Recall once per bot covers a status
 * webhook that never came. Each run looks at its own window, so a bot is reported once per replica.
 */
export async function reportJoinTimeouts(windowMs: number, now = Date.now()): Promise<void> {
  const to = new Date(now - JOIN_TIMEOUT_MS)
  const from = new Date(to.getTime() - windowMs)
  // A Task is never last active before it was created: this bound uses the lastActiveAt index.
  const waiting = await agentConversations()
    .find({
      lastActiveAt: { $gte: from },
      createdAt: { $gte: from, $lt: to },
      'meeting.botId': { $exists: true },
      'meeting.endedAt': { $exists: false },
    })
    .toArray()

  for (const task of waiting) {
    const botId = task.meeting?.botId ?? ''
    const creds = await resolveMeetingBotCredentials(botId)
    // A refused request is already logged as request_failed.
    const status = await (creds ? meetingBotStatus(botId, creds) : meetingBotStatus(botId)).catch(
      () => null,
    )

    if (status && !status.joined)
      logMeetingBotFailure('join_timeout', {
        code: status.last?.code,
        sub_code: status.last?.sub_code,
        bot_id: botId,
        session_id: task.sessionId,
        platform: meetingPlatform(task.meeting?.url ?? ''),
      })
  }
}

/**
 * How a bot's attempt ended, logged on its first call_ended: it got in, or its call ended before
 * it did (a waiting room nobody opened ends this way, not as bot.fatal). A bot its Task told to
 * leave before it got in was cancelled, which is neither.
 */
export async function logJoinOutcome(
  task: AgentConversation,
  ended: { code?: string; sub_code?: string | null },
  knownStatus?: { joined: boolean } | null,
): Promise<{ joined: boolean } | null> {
  const { botId, url } = task.meeting ?? { botId: '', url: '' }
  const status =
    knownStatus !== undefined
      ? knownStatus
      : await (async () => {
          const creds = await resolveMeetingBotCredentials(botId)

          // A refused request is already logged as request_failed.
          return (creds ? meetingBotStatus(botId, creds) : meetingBotStatus(botId)).catch(
            () => null,
          )
        })()
  const details = {
    code: ended.code,
    sub_code: ended.sub_code,
    bot_id: botId,
    session_id: task.sessionId,
    platform: meetingPlatform(url),
  }

  if (!status) return null
  if (status.joined) logEvent('info', 'meeting_bot.joined', details)
  else if (ended.sub_code !== 'bot_received_leave_call')
    logMeetingBotFailure('failed_before_join', details)

  return status
}

/**
 * Forces any active meeting bot past `maxDurationSeconds` (default 2 hours) to leave its call
 * and marks its Task ended so an idle or silent call cannot keep billing indefinitely.
 */
export async function enforceMeetingDurationCaps(
  now = Date.now(),
  maxDurationSeconds = config.meetings.recall?.maxDurationSeconds ?? DEFAULT_MAX_DURATION_SECONDS,
): Promise<number> {
  const cutoff = new Date(now - maxDurationSeconds * 1000)
  const expired = await agentConversations()
    .find({
      createdAt: { $lte: cutoff },
      'meeting.botId': { $exists: true },
      'meeting.endedAt': { $exists: false },
    })
    .toArray()

  let ended = 0

  for (const task of expired) {
    const botId = task.meeting?.botId

    if (!botId) continue
    // Bots tracked in mexerica_meeting_bots are handled by the unified reconciler.
    const tracked = await findMeetingBotByBotId(botId)

    if (tracked && tracked.status === 'ended') continue
    const creds = await resolveMeetingBotCredentials(botId)
    // Only mark ended once Recall accepts the leave (or says the bot already left);
    // a transient failure leaves it open so the next probe retries.
    const left = await (creds ? leaveMeeting(botId, creds) : leaveMeeting(botId)).then(
      () => true,
      () => false,
    )

    if (!left) continue
    const updated = await agentConversations().updateOne(
      { sessionId: task.sessionId, 'meeting.endedAt': { $exists: false } },
      { $set: { 'meeting.endedAt': new Date(now) } },
    )

    if (updated.modifiedCount > 0) {
      ended += 1
      logEvent('info', 'meeting_bot.max_duration_reached', {
        bot_id: botId,
        session_id: task.sessionId,
        max_duration_seconds: maxDurationSeconds,
        platform: meetingPlatform(task.meeting?.url ?? ''),
      })
    }
  }

  return ended
}
