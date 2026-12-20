import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { logEvent } from '@/lib/observability'
import { meterMeetingBot } from '@/mexerica/metering/sources'

import {
  computeBillableSeconds,
  extractRecallTimeline,
  findMeetingBotByBotId,
  meetingBots,
  resolveMeetingBotCredentials,
} from './bot-store'
import {
  hasRemainingMeetingCredits,
  isToolCreditsBillingEnabled,
  retryPendingMeetingSettlements,
  settleMeetingBotCredits,
} from './credits'
import { enforceMeetingDurationCaps, JOIN_TIMEOUT_MS, reportJoinTimeouts } from './join-outcomes'
import {
  leaveMeeting,
  logMeetingBotFailure,
  meetingBotDetails,
  meetingBotStatus,
  OUT_OF_CALL_CODES,
} from './recall'

import type { MeetingBotRecord, RecallCredentials, RecallStatusChange } from './bot-store'

/** Wait this long before treating a bot without a Task sessionId as an orphan left by a crash. */
export const ORPHAN_GRACE_MS = 2 * 60_000

async function leaveWithBotCreds(botId: string, creds?: RecallCredentials): Promise<void> {
  if (creds) await leaveMeeting(botId, creds)
  else await leaveMeeting(botId)
}

async function fetchStatusWithCreds(
  botId: string,
  creds?: RecallCredentials,
): Promise<{ joined: boolean; last?: RecallStatusChange; changes?: RecallStatusChange[] } | null> {
  const hasLiveCreds = Boolean(creds?.apiKey || config.meetings.recall?.apiKey)

  if (hasLiveCreds) {
    const detailed = await meetingBotDetails(botId, creds).catch(() => null)

    if (detailed) return detailed
  }

  return (creds ? meetingBotStatus(botId, creds) : meetingBotStatus(botId)).catch(() => null)
}

async function emitMetering(record: MeetingBotRecord, endedAt: Date, billableSeconds: number) {
  if (!record.botId || record.meteredAt) return
  await meterMeetingBot({
    botId: record.botId,
    payerUserId: record.userId,
    teamId: record.teamId,
    parentBotSessionId: record.parentBotSessionId,
    keySource: record.accountKind,
    seconds: billableSeconds,
    ok: record.joined || billableSeconds > 0,
    at: endedAt,
  })
  await meetingBots().updateOne({ _id: record._id }, { $set: { meteredAt: new Date() } })
}

export async function finalizeMeetingBot(
  recordOrBotId: MeetingBotRecord | string,
  options: {
    endedAt?: Date
    code?: string
    subCode?: string | null
    joined?: boolean
    changes?: readonly RecallStatusChange[]
    fetchDetails?: boolean
  } = {},
): Promise<MeetingBotRecord | null> {
  const record =
    typeof recordOrBotId === 'string' ? await findMeetingBotByBotId(recordOrBotId) : recordOrBotId

  if (!record) return null
  const now = options.endedAt ?? new Date()
  let changes = options.changes

  if (!changes && options.fetchDetails && record.botId) {
    const creds = await resolveMeetingBotCredentials(record.botId)
    const status = await fetchStatusWithCreds(record.botId, creds)

    if (status?.changes?.length) changes = status.changes
    else if (status) options.joined ??= status.joined
  }

  const timeline = changes?.length ? extractRecallTimeline(changes) : undefined
  const joiningAt = timeline?.joiningAt ?? record.joiningAt
  const joinedAt = timeline?.joinedAt ?? record.joinedAt
  const endedAt = timeline?.endedAt ?? record.endedAt ?? now
  const joined = Boolean(record.joined || options.joined || timeline?.joined)
  const billableSeconds =
    record.billableSeconds ??
    computeBillableSeconds({ createdAt: record.createdAt, joiningAt, endedAt })
  const settlementStatus =
    record.accountKind === 'ours' && billableSeconds > 0 ? 'pending' : 'not_applicable'

  const updated = await meetingBots().findOneAndUpdate(
    { _id: record._id },
    {
      $set: {
        status: 'ended',
        endedAt,
        joined,
        ...(joiningAt ? { joiningAt } : {}),
        ...(joinedAt ? { joinedAt } : {}),
        lastStatusCode:
          options.code ?? timeline?.last?.code ?? record.lastStatusCode ?? 'call_ended',
        lastStatusSubCode:
          options.subCode !== undefined
            ? options.subCode
            : (timeline?.last?.sub_code ?? record.lastStatusSubCode ?? null),
        billableSeconds,
        settlementStatus: record.settlementStatus === 'settled' ? 'settled' : settlementStatus,
      },
    },
    { returnDocument: 'after' },
  )

  if (record.sessionId)
    await agentConversations().updateOne(
      { sessionId: record.sessionId, 'meeting.endedAt': { $exists: false } },
      { $set: { 'meeting.endedAt': endedAt } },
    )

  const finalized = updated ?? {
    ...record,
    status: 'ended' as const,
    endedAt,
    joined,
    billableSeconds,
  }

  await emitMetering(finalized, endedAt, billableSeconds)
  if (finalized.accountKind === 'ours' && billableSeconds > 0 && isToolCreditsBillingEnabled()) {
    await settleMeetingBotCredits(finalized).catch(() => undefined)
  }

  return finalized
}

async function reconcileActiveBot(
  bot: MeetingBotRecord,
  now: number,
): Promise<{
  ended: number
  timedOut: number
}> {
  if (!bot.botId) {
    if (now - bot.createdAt.getTime() >= ORPHAN_GRACE_MS) {
      await meetingBots().updateOne(
        { _id: bot._id, status: { $in: ['creating', 'active'] } },
        { $set: { status: 'failed', endedAt: new Date(now), billableSeconds: 0 } },
      )
    }

    return { ended: 0, timedOut: 0 }
  }

  const creds = await resolveMeetingBotCredentials(bot.botId)
  const ageMs = now - bot.createdAt.getTime()

  // Orphan bot whose Task creation crashed or failed to leave: pull it out right away.
  if (!bot.sessionId && ageMs >= ORPHAN_GRACE_MS) {
    const left = await leaveWithBotCreds(bot.botId, creds).then(
      () => true,
      () => false,
    )

    if (!left) return { ended: 0, timedOut: 0 }
    await finalizeMeetingBot(bot, {
      endedAt: new Date(now),
      code: 'call_ended',
      subCode: 'orphan_reconciled',
      fetchDetails: true,
    })

    return { ended: 1, timedOut: 0 }
  }

  const details = await fetchStatusWithCreds(bot.botId, creds)

  // Recall already considers the bot out of the call (e.g. missed end webhook): settle it now.
  if (details?.last?.code && OUT_OF_CALL_CODES.has(details.last.code)) {
    await finalizeMeetingBot(bot, {
      endedAt: new Date(now),
      code: details.last.code,
      subCode: details.last.sub_code ?? null,
      joined: details.joined,
      changes: details.changes,
    })

    return { ended: 1, timedOut: 0 }
  }

  let timedOut = 0

  if (details && !details.joined && ageMs >= JOIN_TIMEOUT_MS && !bot.joinTimeoutLoggedAt) {
    logMeetingBotFailure('join_timeout', {
      code: details.last?.code,
      sub_code: details.last?.sub_code,
      bot_id: bot.botId,
      session_id: bot.sessionId,
      platform: bot.platform,
    })
    await meetingBots().updateOne(
      { _id: bot._id },
      { $set: { joinTimeoutLoggedAt: new Date(now) } },
    )
    timedOut = 1
  }

  const capMs = bot.capSeconds * 1000
  const creditsExhausted =
    bot.accountKind === 'ours' &&
    isToolCreditsBillingEnabled() &&
    !(await hasRemainingMeetingCredits(bot.teamId))

  if (ageMs >= capMs || creditsExhausted) {
    const left = await leaveWithBotCreds(bot.botId, creds).then(
      () => true,
      () => false,
    )

    if (left) {
      const subCode = creditsExhausted ? 'tool_credits_exhausted' : 'max_duration_reached'

      await finalizeMeetingBot(bot, {
        endedAt: new Date(now),
        code: 'call_ended',
        subCode,
        joined: details?.joined,
        changes: details?.changes,
      })
      logEvent(
        'info',
        creditsExhausted ? 'meeting_bot.credits_exhausted' : 'meeting_bot.max_duration_reached',
        {
          bot_id: bot.botId,
          session_id: bot.sessionId,
          max_duration_seconds: bot.capSeconds,
          platform: bot.platform,
        },
      )

      return { ended: 1, timedOut }
    }
  }

  return { ended: 0, timedOut }
}

/** Reconciles open bots (orphans, missed end webhooks, join timeouts, duration/credit caps) and retries unmetered/unsettled bots. */
export async function reconcileMeetingBots(
  windowMs: number,
  now = Date.now(),
): Promise<{ ended: number; timedOut: number; metered: number; settled: number }> {
  let ended = 0
  let timedOut = 0
  let metered = 0

  const openBots = await meetingBots()
    .find({ status: { $in: ['creating', 'active'] } })
    .toArray()

  for (const bot of openBots) {
    const result = await reconcileActiveBot(bot, now)

    ended += result.ended
    timedOut += result.timedOut
  }

  const unmetered = await meetingBots()
    .find({ status: 'ended', botId: { $exists: true }, meteredAt: { $exists: false } })
    .toArray()

  for (const bot of unmetered) {
    const endedAt = bot.endedAt ?? new Date(now)
    const billableSeconds =
      bot.billableSeconds ??
      computeBillableSeconds({ createdAt: bot.createdAt, joiningAt: bot.joiningAt, endedAt })

    await emitMetering(bot, endedAt, billableSeconds)
    metered += 1
  }

  const settled = await retryPendingMeetingSettlements()

  await reportJoinTimeouts(windowMs, now)
  ended += await enforceMeetingDurationCaps(now)

  return { ended, timedOut, metered, settled }
}
