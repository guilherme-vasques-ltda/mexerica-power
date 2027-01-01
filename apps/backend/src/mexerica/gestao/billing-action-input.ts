import { isIP } from 'node:net'

import { isRecordId } from './profiles'
import { billingActionName } from './billing-action-table'

import type { BillingActionName } from '../cloud-checkout/store'
import type { BillingActionIntent } from '../cloud-commerce/billing-action-state'

export type BillingActionRequest = {
  action: BillingActionName
  teamId: string
  purchaseId: string
  attemptKey: string
  teamName: string
  reason: string
  values: Record<string, unknown>
  fingerprint?: string
  expiresAt?: Date
  ticket?: unknown
  response?: unknown
}

const ATTEMPT = /^[A-Za-z0-9_-]{16,80}$/
const FINGERPRINT = /^[A-Za-z0-9_-]{43}$/
const sensitiveReasons = [
  /\b(?:sk|rk)_(?:live|test)_[a-z0-9]+\b/iu,
  /\bwhsec_[a-z0-9]+\b/iu,
  /\bBearer\s+\S+/iu,
  /(?:\d[ -]?){13,19}/u,
]

function allowedFields(action: BillingActionName, stage: 'preview' | 'act') {
  const actionFields =
    action === 'change_plan'
      ? ['audience', 'people', 'interval']
      : action === 'cancel'
        ? ['when']
        : action === 'resolve_payment' || action === 'resolve_handoff'
          ? ['how']
          : []
  const common = ['teamId', 'purchaseId', 'action', 'attemptKey', 'teamName', 'reason']
  const confirmation = stage === 'act' ? ['fingerprint', 'expiresAt', 'ticket', 'response'] : []

  return new Set([...common, ...actionFields, ...confirmation])
}

function valuesOf(action: BillingActionName, body: Record<string, unknown>) {
  if (action === 'change_plan') {
    if (
      (body.audience !== 'personal' && body.audience !== 'business') ||
      typeof body.people !== 'number' ||
      !Number.isSafeInteger(body.people) ||
      body.people < 1 ||
      (body.interval !== 'month' && body.interval !== 'year')
    )
      return null

    return { audience: body.audience, people: body.people, interval: body.interval }
  }
  if (action === 'cancel')
    return body.when === 'period_end' || body.when === 'now' ? { when: body.when } : null
  if (action === 'resolve_payment')
    return body.how === 'settled' || body.how === 'recheck' ? { how: body.how } : null
  if (action === 'resolve_handoff')
    return body.how === 'resume_delivery' || body.how === 'close_waiting' ? { how: body.how } : null

  return {}
}

export function parseBillingActionRequest(
  body: Record<string, unknown>,
  stage: 'preview' | 'act',
  now: Date,
): BillingActionRequest | null {
  const action = billingActionName(body.action)

  if (!action || Object.keys(body).some((key) => !allowedFields(action, stage).has(key)))
    return null
  const values = valuesOf(action, body)
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
  const teamName = typeof body.teamName === 'string' ? body.teamName.trim() : ''

  if (
    !isRecordId(body.teamId) ||
    typeof body.purchaseId !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{2,127}$/u.test(body.purchaseId) ||
    typeof body.attemptKey !== 'string' ||
    !ATTEMPT.test(body.attemptKey) ||
    !teamName ||
    teamName.length > 120 ||
    /\p{Cc}/u.test(teamName) ||
    reason.length < 3 ||
    reason.length > 200 ||
    /\p{Cc}/u.test(reason) ||
    sensitiveReasons.some((pattern) => pattern.test(reason)) ||
    (reason.match(/[a-f\d:.]+/giu) ?? []).some((token) => isIP(token)) ||
    !values
  )
    return null

  if (stage === 'preview')
    return {
      action,
      teamId: body.teamId,
      purchaseId: body.purchaseId,
      attemptKey: body.attemptKey,
      teamName,
      reason,
      values,
    }
  const fingerprint = body.fingerprint
  const expiresAt = typeof body.expiresAt === 'string' ? new Date(body.expiresAt) : null

  if (
    typeof fingerprint !== 'string' ||
    !FINGERPRINT.test(fingerprint) ||
    !expiresAt ||
    Number.isNaN(expiresAt.getTime()) ||
    expiresAt.toISOString() !== body.expiresAt ||
    expiresAt.getTime() > now.getTime() + 2 * 60_000
  )
    return null

  return {
    action,
    teamId: body.teamId,
    purchaseId: body.purchaseId,
    attemptKey: body.attemptKey,
    teamName,
    reason,
    values,
    fingerprint,
    expiresAt,
    ticket: body.ticket,
    response: body.response,
  }
}

export function billingIntent(
  request: BillingActionRequest,
  values: Record<string, unknown>,
): BillingActionIntent {
  return {
    action: request.action,
    values,
    reason: request.reason,
    teamName: request.teamName,
    attemptKey: request.attemptKey,
  }
}
