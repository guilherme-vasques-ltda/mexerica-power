import { metaPdfLimits } from '../../../shared/mexerica/meta-pdf'

import type {
  MetaPdfConnectionView,
  MetaPdfDestination,
  MetaPdfIssue,
  MetaPdfOffer,
  MetaPdfResult,
} from '../../../shared/mexerica/meta-pdf'

export type MetaPdfAnswer<T> = { ok: true; value: T } | { ok: false; issue: MetaPdfIssue }
export type MetaPdfAvailability = { destination: MetaPdfDestination; expiresAt: number }
export type MetaPdfConfigured = Extract<MetaPdfConnectionView, { status: 'configured' }>

/** The host side of reading a PDF with Meta (MEP-1474): the window never holds the key or the file. */
export type MetaPdfWindowApi = {
  connection(teamId: string): Promise<MetaPdfConnectionView>
  connect(input: {
    teamId: string
    key: string
    payerLabel: string
  }): Promise<MetaPdfAnswer<MetaPdfConfigured>>
  revoke(input: { teamId: string; revision: string }): Promise<MetaPdfAnswer<unknown>>
  test(teamId: string): Promise<MetaPdfAnswer<unknown>>
  available(teamId: string): Promise<MetaPdfAvailability | null>
  preview(input: { teamId: string; question: string }): Promise<MetaPdfAnswer<MetaPdfOffer>>
  run(input: { teamId: string; approvalId: string }): Promise<MetaPdfAnswer<MetaPdfResult>>
  discard(input: { teamId: string; approvalId: string }): Promise<unknown>
}

const METHODS = [
  'connection',
  'connect',
  'revoke',
  'test',
  'available',
  'preview',
  'run',
  'discard',
] as const
const ISSUES: readonly MetaPdfIssue[] = [
  'unavailable',
  'invalid_media',
  'protected_pdf',
  'page_limit',
  'cost_unverified',
  'consent_required',
  'cancelled',
  'failed',
]

export const QUESTION_LIMIT = 4000

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
const whole = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0

/** The host methods, or null on a host that does not offer them: then the menu item stays hidden. */
export function metaPdfApi(): MetaPdfWindowApi | null {
  const api = record(record((globalThis as { window?: unknown }).window)?.api)
  const metaPdf = record(api?.metaPdf)

  return metaPdf && METHODS.every((name) => typeof metaPdf[name] === 'function')
    ? (metaPdf as unknown as MetaPdfWindowApi)
    : null
}

/** A host answer as the window trusts it: a strange value is a failure, never a success. */
export function answerOf<T>(raw: unknown, valid: (value: unknown) => value is T): MetaPdfAnswer<T> {
  const body = record(raw)

  if (body?.ok === true && valid(body.value)) return { ok: true, value: body.value }
  if (body?.ok === false && ISSUES.includes(body.issue as MetaPdfIssue))
    return { ok: false, issue: body.issue as MetaPdfIssue }

  return { ok: false, issue: 'failed' }
}

export const anything = (_: unknown): _ is unknown => true

function destination(value: unknown): value is MetaPdfDestination {
  const row = record(value)

  return row?.provider === 'meta' && text(row.model) && text(row.payerLabel)
}

export function isConnectionView(value: unknown): value is MetaPdfConnectionView {
  const row = record(value)

  if (row?.status === 'unavailable' || row?.status === 'missing') return true

  return isConfigured(value)
}

export function isConfigured(value: unknown): value is MetaPdfConfigured {
  const row = record(value)

  return row?.status === 'configured' && text(row.revision) && text(row.payerLabel)
}

export function isAvailability(value: unknown): value is MetaPdfAvailability {
  const row = record(value)

  return Boolean(row) && destination(row?.destination) && whole(row?.expiresAt)
}

function coverage(value: unknown) {
  const row = record(value)

  return (
    whole(row?.pages) &&
    row.pages >= 1 &&
    row.pages <= metaPdfLimits.pages &&
    row.textThrough === row.pages &&
    row.visualThrough === Math.min(row.pages, metaPdfLimits.visualPages)
  )
}

/** One PDF, the question as asked and a positive ceiling, or not an offer at all. */
export function offerFor(question: string) {
  return (value: unknown): value is MetaPdfOffer => {
    const row = record(value)
    const file = record(row?.file)

    return (
      Boolean(row) &&
      text(row?.approvalId) &&
      whole(row?.expiresAt) &&
      destination(row?.destination) &&
      text(file?.id) &&
      text(file?.name) &&
      whole(file?.bytes) &&
      row?.question === question &&
      coverage(row?.coverage) &&
      whole(row?.maxUsdMicros) &&
      (row?.maxUsdMicros as number) > 0
    )
  }
}

export function isResult(value: unknown): value is MetaPdfResult {
  const row = record(value)

  return (
    typeof row?.text === 'string' &&
    coverage(row.coverage) &&
    Array.isArray(row.sources) &&
    row.sources.every((item) => {
      const source = record(item)

      return (
        whole(source?.page) &&
        source.page >= 1 &&
        (source.kind === 'text' || source.kind === 'visual') &&
        typeof source.excerpt === 'string' &&
        source.verification === 'unverified'
      )
    })
  )
}
