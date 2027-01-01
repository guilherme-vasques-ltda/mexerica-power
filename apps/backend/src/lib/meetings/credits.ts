// Workspace tool-credits wallet client over the MEXERICA_BILLING_URL boundary (MEP-834).
// Keeps payment providers, plans, and pricing strictly outside the open-source repository.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import {
  BILLING_TIMEOUT_MS,
  billingBaseUrl,
  billingHeaders,
  check,
  settle,
} from '@/mexerica/credits/client'

import { meetingBots } from './bot-store'

import type { MeetingBotRecord } from './bot-store'

const MIN_MEETING_CAP_SECONDS = 60

export const MAX_SETTLEMENT_RETRIES = 10

export { billingBaseUrl }

/** True when an external billing service (`MEXERICA_BILLING_URL`) is configured; false on self-host. */
export function isToolCreditsBillingEnabled(): boolean {
  return billingBaseUrl() !== null
}

function insufficientCreditsError(detail?: string): AppError {
  return new AppError(
    402,
    'insufficient_tool_credits',
    detail ||
      'Insufficient workspace tool credits for this meeting. Buy a credit pack in Settings → Billing or connect your own Recall.ai account (BYOK) in Workspace Settings.',
  )
}

export type MeetingCreditPreCheck = {
  enforced: boolean
  capSeconds: number
  balanceCredits?: number
}

/**
 * Verifies workspace tool-credits balance before launching a managed (`ours`) meeting bot and
 * clamps the meeting's hard duration cap (`capSeconds`) to what the balance can cover (never
 * exceeding `maxDurationSeconds`, default 2h). No-op on self-host without `MEXERICA_BILLING_URL`.
 */
export async function checkMeetingCreditsBeforeJoin(input: {
  teamId: string
  userId: string
  maxDurationSeconds: number
  sttProvider?: string
  upstream?: typeof fetch
}): Promise<MeetingCreditPreCheck> {
  const base = billingBaseUrl()

  if (!base) return { enforced: false, capSeconds: input.maxDurationSeconds }
  const result = await check({
    teamId: input.teamId,
    feature: 'meetings',
    payload: {
      userId: input.userId,
      requestedSeconds: input.maxDurationSeconds,
      ...(input.sttProvider ? { sttProvider: input.sttProvider } : {}),
    },
    upstream: input.upstream,
  })

  if (result.status === 'insufficient') throw insufficientCreditsError(result.message)
  if (result.status === 'unavailable') {
    throw new AppError(
      503,
      'billing_unavailable',
      'Tool credits billing service is temporarily unavailable. Try again or connect your own Recall.ai account (BYOK).',
    )
  }
  if (result.status === 'not_enforced')
    return { enforced: false, capSeconds: input.maxDurationSeconds }

  const payload = result.payload
  const affordable =
    typeof payload?.maxDurationSeconds === 'number' && Number.isFinite(payload.maxDurationSeconds)
      ? Math.floor(payload.maxDurationSeconds)
      : input.maxDurationSeconds

  if (affordable < MIN_MEETING_CAP_SECONDS) {
    throw insufficientCreditsError()
  }

  return {
    enforced: true,
    capSeconds: Math.min(input.maxDurationSeconds, affordable),
    ...(typeof payload?.balanceCredits === 'number'
      ? { balanceCredits: payload.balanceCredits }
      : {}),
  }
}

/**
 * Checks whether a workspace with an active managed (`ours`) meeting bot still has tool credits.
 * Only returns `false` when billing explicitly confirms depletion (`depleted: true` or
 * `balanceCredits <= 0`) so transient network errors never prematurely drop an active call.
 */
export async function hasRemainingMeetingCredits(teamId: string): Promise<boolean> {
  const base = billingBaseUrl()

  if (!base) return true
  try {
    const response = await fetch(
      `${base}/teams/${encodeURIComponent(teamId)}/tool-credits/balance?feature=meetings`,
      {
        method: 'GET',
        headers: billingHeaders(),
        redirect: 'error',
        signal: AbortSignal.timeout(BILLING_TIMEOUT_MS),
      },
    )

    if (response.status === 402) return false
    if (!response.ok) return true
    const payload = (await response.json().catch(() => null)) as {
      depleted?: unknown
      balanceCredits?: unknown
    } | null

    if (payload?.depleted === true) return false
    if (typeof payload?.balanceCredits === 'number' && payload.balanceCredits <= 0) return false

    return true
  } catch {
    return true
  }
}

/**
 * Settles actual billable meeting usage (including waiting-room time from `joining_call` through
 * call end, plus STT/TTS counters) against `MEXERICA_BILLING_URL` with idempotency key `botId`.
 */
export async function settleMeetingBotCredits(
  record: MeetingBotRecord,
): Promise<'settled' | 'pending' | 'not_applicable'> {
  if (record.accountKind !== 'ours' || !record.botId) return 'not_applicable'
  const billableSeconds = record.billableSeconds ?? 0

  if (billableSeconds <= 0) return 'not_applicable'
  if (record.settlementStatus === 'settled') return 'settled'
  const idempotencyKey = `meeting-bot:${record.botId}`

  if (!billingBaseUrl()) return 'not_applicable'

  const result = await settle({
    teamId: record.teamId,
    feature: 'meetings',
    idempotencyKey,
    units: { billableSeconds },
    attributes: {
      botId: record.botId,
      userId: record.userId,
      billableSeconds,
      includesWaitingRoom: true,
      joined: record.joined,
      sttProvider: config.meetings.recall?.sttProvider ?? 'deepgram',
      ttsChars: record.ttsChars ?? 0,
      ttsCalls: record.ttsCalls ?? 0,
      startedAt: (record.joiningAt ?? record.createdAt).toISOString(),
      endedAt: (record.endedAt ?? new Date()).toISOString(),
    },
  })

  if (result === 'settled') {
    await meetingBots().updateOne(
      { _id: record._id },
      {
        $set: { settlementStatus: 'settled', settledAt: new Date() },
        $inc: { settlementAttempts: 1 },
      },
    )

    return 'settled'
  }

  logEvent('warn', 'meeting_bot.settlement_failed', {
    bot_id: record.botId,
    team_id: record.teamId,
  })

  await meetingBots().updateOne(
    { _id: record._id },
    { $set: { settlementStatus: 'pending' }, $inc: { settlementAttempts: 1 } },
  )

  return 'pending'
}

/** Retries pending managed (`ours`) meeting settlements up to `MAX_SETTLEMENT_RETRIES`. */
export async function retryPendingMeetingSettlements(): Promise<number> {
  if (!isToolCreditsBillingEnabled()) return 0
  const pending = await meetingBots()
    .find({
      status: 'ended',
      accountKind: 'ours',
      settlementStatus: 'pending',
      settlementAttempts: { $lt: MAX_SETTLEMENT_RETRIES },
    })
    .toArray()
  let settled = 0

  for (const bot of pending) {
    if ((await settleMeetingBotCredits(bot)) === 'settled') settled += 1
  }

  return settled
}
