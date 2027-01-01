import { AppError } from '@/lib/errors'

import type { StockQuote } from '../cloud-stock/commerce'
import type { PlanAudience } from '../plans'
import type { CloudReturnTo } from './return-target'

export type CloudAudienceSelection = { audience: PlanAudience; people: number }

export type CloudReserveRequest = CloudAudienceSelection & {
  interval: StockQuote['interval']
  attemptKey: string
  returnTo: CloudReturnTo
  revision: string
  currency: string
  amountMinor: number
  units: number
}

/** The offer as the person saw it. */
export type ReviewedOffer = Pick<
  CloudReserveRequest,
  'revision' | 'currency' | 'amountMinor' | 'units'
>

export type CloudResumeRequest = ReviewedOffer & { attemptKey: string; returnTo: CloudReturnTo }

const invalid = () =>
  new AppError(400, 'invalid_purchase_request', 'Invalid cloud purchase request')

export function parseCloudAudienceSelection(
  audience: unknown,
  people: unknown,
): CloudAudienceSelection {
  if (audience !== 'personal' && audience !== 'business')
    throw new AppError(400, 'invalid_audience', 'Unsupported audience')
  const count = typeof people === 'string' && people.trim() ? Number(people) : people

  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1)
    throw new AppError(400, 'invalid_people', 'People must be a whole positive number')
  if (audience === 'personal' && count !== 1)
    throw new AppError(400, 'invalid_people', 'A personal offer supports one person')

  return { audience, people: count }
}

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw invalid()

  return value as Record<string, unknown>
}

function safePositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function parseAttempt(body: Record<string, unknown>) {
  if (
    typeof body.attemptKey !== 'string' ||
    body.attemptKey.trim() === '' ||
    body.attemptKey.length > 128 ||
    (body.returnTo !== 'web' && body.returnTo !== 'desktop')
  )
    throw invalid()

  return { attemptKey: body.attemptKey, returnTo: body.returnTo as CloudReturnTo }
}

function parseReviewedOffer(body: Record<string, unknown>): ReviewedOffer {
  if (
    typeof body.revision !== 'string' ||
    !/^[1-9]\d*$/.test(body.revision) ||
    typeof body.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(body.currency) ||
    !safePositiveInteger(body.amountMinor) ||
    !safePositiveInteger(body.units) ||
    body.units > 20
  )
    throw invalid()

  return {
    revision: body.revision,
    currency: body.currency,
    amountMinor: body.amountMinor,
    units: body.units,
  }
}

export function matchesReviewed(reviewed: ReviewedOffer, quote: StockQuote) {
  return (
    reviewed.revision === String(quote.version) &&
    reviewed.currency === quote.currency.toUpperCase() &&
    reviewed.amountMinor === quote.amountMinor &&
    reviewed.units === (quote.units ?? 1)
  )
}

export function parseCloudReserveRequest(value: unknown): CloudReserveRequest {
  const body = object(value)
  const allowed = new Set([
    'audience',
    'people',
    'interval',
    'attemptKey',
    'returnTo',
    'revision',
    'currency',
    'amountMinor',
    'units',
  ])

  if (Object.keys(body).some((key) => !allowed.has(key))) throw invalid()
  const selection = parseCloudAudienceSelection(body.audience, body.people)

  if (body.interval !== 'month' && body.interval !== 'year') throw invalid()

  return {
    ...selection,
    interval: body.interval,
    ...parseAttempt(body),
    ...parseReviewedOffer(body),
  }
}

export function parseCloudResumeRequest(value: unknown): CloudResumeRequest {
  const body = object(value)
  const allowed = new Set([
    'attemptKey',
    'returnTo',
    'revision',
    'currency',
    'amountMinor',
    'units',
  ])

  if (Object.keys(body).some((key) => !allowed.has(key))) throw invalid()

  return { ...parseAttempt(body), ...parseReviewedOffer(body) }
}
