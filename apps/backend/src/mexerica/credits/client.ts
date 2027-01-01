import { config } from '@/config'
import { stripTrailingSlashes } from '@/lib/agent/text-scan'

import type { UsageService } from '@/config/mexerica-metering'

export const BILLING_TIMEOUT_MS = 10_000

type JsonObject = Record<string, unknown>
export type BillingFetch = (input: string | Request | URL, init?: RequestInit) => Promise<Response>

export type CreditCheckResult =
  | { status: 'not_enforced' }
  | { status: 'allowed'; payload: JsonObject }
  | { status: 'insufficient'; message?: string }
  | { status: 'unavailable' }

export function billingBaseUrl(): string | null {
  const raw = config.box.billingUrl?.trim()

  return raw ? stripTrailingSlashes(raw) : null
}

export function billingHeaders(authHeader?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = config.box.billingServiceToken?.trim()

  if (authHeader) headers.Authorization = authHeader
  else if (token) headers.Authorization = `Bearer ${token}`

  return headers
}

export async function check(input: {
  teamId: string
  feature: UsageService
  payload: JsonObject
  upstream?: BillingFetch
}): Promise<CreditCheckResult> {
  const base = billingBaseUrl()

  if (!base) return { status: 'not_enforced' }

  try {
    const response = await (input.upstream ?? fetch)(
      `${base}/teams/${encodeURIComponent(input.teamId)}/tool-credits/check`,
      {
        method: 'POST',
        headers: billingHeaders(),
        body: JSON.stringify({ feature: input.feature, ...input.payload }),
        redirect: 'error',
        signal: AbortSignal.timeout(BILLING_TIMEOUT_MS),
      },
    )

    if (response.status === 402) {
      const payload = await response.json().catch(() => null)

      return {
        status: 'insufficient',
        ...(isJsonObject(payload) && safeMessage(payload.message)
          ? { message: safeMessage(payload.message) }
          : {}),
      }
    }
    if (!response.ok) return { status: 'unavailable' }

    const payload: unknown = await response.json().catch(() => null)

    if (!isJsonObject(payload)) return { status: 'unavailable' }
    if (payload.allowed === false) {
      return {
        status: 'insufficient',
        ...(safeMessage(payload.message) ? { message: safeMessage(payload.message) } : {}),
      }
    }

    return { status: 'allowed', payload }
  } catch {
    return { status: 'unavailable' }
  }
}

export async function settle(input: {
  teamId: string
  feature: UsageService
  idempotencyKey: string
  units: Record<string, number>
  attributes: JsonObject
  upstream?: BillingFetch
}): Promise<'settled' | 'pending'> {
  const base = billingBaseUrl()

  if (!base) return 'pending'

  try {
    const payload = {
      idempotencyKey: input.idempotencyKey,
      feature: input.feature,
      ...input.attributes,
      ...input.units,
    }

    payload.idempotencyKey = input.idempotencyKey
    payload.feature = input.feature

    const response = await (input.upstream ?? fetch)(
      `${base}/teams/${encodeURIComponent(input.teamId)}/tool-credits/settle`,
      {
        method: 'POST',
        headers: {
          ...billingHeaders(),
          'Idempotency-Key': input.idempotencyKey,
        },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: AbortSignal.timeout(BILLING_TIMEOUT_MS),
      },
    )

    return response.ok || response.status === 409 ? 'settled' : 'pending'
  } catch {
    return 'pending'
  }
}

function isJsonObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function safeMessage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const token = config.box.billingServiceToken?.trim()

  return token && value.includes(token) ? undefined : value
}
