// Workspace tool-credits wallet client over the MEXERICA_BILLING_URL boundary (MEP-834).
// Keeps payment providers, plans, and pricing strictly outside the open-source repository.
import { config } from '@/config'
import { stripTrailingSlashes } from '@/lib/agent/text-scan'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { meetingBots } from './bot-store'

import type { MeetingBotRecord } from './bot-store'

const BILLING_TIMEOUT_MS = 10_000
const MIN_MEETING_CAP_SECONDS = 60

export const MAX_SETTLEMENT_RETRIES = 10

export function billingBaseUrl(): string | null {
  const raw = config.box.billingUrl?.trim()

  return raw ? stripTrailingSlashes(raw) : null
}

/** True when an external billing service (`MEXERICA_BILLING_URL`) is configured; false on self-host. */
export function isToolCreditsBillingEnabled(): boolean {
  return billingBaseUrl() !== null
}

function billingHeaders(authHeader?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = config.box.billingServiceToken?.trim()

  if (authHeader) headers.Authorization = authHeader
  else if (token) headers.Authorization = `Bearer ${token}`

  return headers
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
  const upstream = input.upstream ?? fetch
  const url = `${base}/teams/${encodeURIComponent(input.teamId)}/tool-credits/check`
  let response: Response

  try {
    response = await upstream(url, {
      method: 'POST',
      headers: billingHeaders(),
      body: JSON.stringify({
        feature: 'meetings',
        userId: input.userId,
        requestedSeconds: input.maxDurationSeconds,
        ...(input.sttProvider ? { sttProvider: input.sttProvider } : {}),
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(BILLING_TIMEOUT_MS),
    })
  } catch {
    throw new AppError(
      503,
      'billing_unavailable',
      'Tool credits billing service is temporarily unavailable. Try again or connect your own Recall.ai account (BYOK).',
    )
  }

  const payload = (await response.json().catch(() => null)) as {
    allowed?: unknown
    maxDurationSeconds?: unknown
    balanceCredits?: unknown
    error?: unknown
    message?: unknown
  } | null

  if (response.status === 402 || payload?.allowed === false) {
    const message = typeof payload?.message === 'string' ? payload.message : undefined

    throw insufficientCreditsError(message)
  }
  if (!response.ok) {
    throw new AppError(
      503,
      'billing_unavailable',
      'Tool credits billing service rejected the pre-check. Try again or connect your own Recall.ai account (BYOK).',
    )
  }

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
export async function hasRemainingMeetingCredits(
  teamId: string,
  upstream: typeof fetch = fetch,
): Promise<boolean> {
  const base = billingBaseUrl()

  if (!base) return true
  try {
    const response = await upstream(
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
  upstream: typeof fetch = fetch,
): Promise<'settled' | 'pending' | 'not_applicable'> {
  if (record.accountKind !== 'ours' || !record.botId) return 'not_applicable'
  const billableSeconds = record.billableSeconds ?? 0

  if (billableSeconds <= 0) return 'not_applicable'
  if (record.settlementStatus === 'settled') return 'settled'
  const base = billingBaseUrl()

  if (!base) return 'not_applicable'
  const idempotencyKey = `meeting-bot:${record.botId}`

  try {
    const response = await upstream(
      `${base}/teams/${encodeURIComponent(record.teamId)}/tool-credits/settle`,
      {
        method: 'POST',
        headers: {
          ...billingHeaders(),
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          idempotencyKey,
          feature: 'meetings',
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
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(BILLING_TIMEOUT_MS),
      },
    )

    if (response.ok || response.status === 409) {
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
      status: response.status,
    })
  } catch (error) {
    logEvent('warn', 'meeting_bot.settlement_error', {
      bot_id: record.botId,
      team_id: record.teamId,
      error_message: error instanceof Error ? error.message : String(error),
    })
  }

  await meetingBots().updateOne(
    { _id: record._id },
    { $set: { settlementStatus: 'pending' }, $inc: { settlementAttempts: 1 } },
  )

  return 'pending'
}

/** Retries pending managed (`ours`) meeting settlements up to `MAX_SETTLEMENT_RETRIES`. */
export async function retryPendingMeetingSettlements(
  upstream: typeof fetch = fetch,
): Promise<number> {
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
    if ((await settleMeetingBotCredits(bot, upstream)) === 'settled') settled += 1
  }

  return settled
}
