import type {
  QuickQuestionAnswer,
  QuickQuestionConnection,
  QuickQuestionContinuation,
  QuickQuestionOffer,
  QuickQuestionReading,
  QuickQuestionSource,
} from '../../../shared/mexerica/quick-question.ts'

/** An answer outside the contract: a failure, never an empty result. */
export class QuickQuestionContractError extends Error {
  constructor() {
    super('Unexpected quick question answer')
    this.name = 'QuickQuestionContractError'
  }
}

type Fields = Record<string, unknown>

function check(valid: boolean): void {
  if (!valid) throw new QuickQuestionContractError()
}

function fields(value: unknown): Fields {
  check(typeof value === 'object' && value !== null && !Array.isArray(value))

  return value as Fields
}

function text(value: unknown): string {
  check(typeof value === 'string' && value.trim() !== '')

  return value as string
}

const optionalText = (value: unknown) => (value === undefined ? undefined : text(value))

function list(value: unknown): unknown[] {
  check(Array.isArray(value))

  return value as unknown[]
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
  check(allowed.includes(value as T))

  return value as T
}

function count(value: unknown): number {
  check(Number.isInteger(value) && (value as number) >= 0)

  return value as number
}

function connection(value: unknown): QuickQuestionConnection {
  const from = fields(value)

  return {
    runtimeId: text(from.runtimeId),
    label: text(from.label),
    models: list(from.models).map(text),
  }
}

/** Null only for a server without quick questions. */
export function parseOffer(value: unknown): QuickQuestionOffer | null {
  if (value === null) return null
  const from = fields(value)
  const research = fields(from.research)

  check(from.version === 1 && typeof research.ready === 'boolean')

  return {
    version: 1,
    ai: oneOf(from.ai, ['ready', 'unsupported', 'missing']),
    connections: list(from.connections).map(connection),
    research: {
      service: research.service === null ? null : text(research.service),
      ready: research.ready as boolean,
      problem: optionalText(research.problem),
      callsPerQuestion: count(research.callsPerQuestion),
      callsPerDay: count(research.callsPerDay),
    },
  }
}

/** What the server still holds of a partial page: a question id and a part from 1 to 9. */
const CONTINUATION = /^[0-9a-f-]{36}:[1-9]$/

function continuation(value: unknown): string | undefined {
  if (value === undefined) return undefined
  check(typeof value === 'string' && CONTINUATION.test(value))

  return value as string
}

function webAddress(value: unknown): string {
  const address = text(value)
  const protocol = URL.canParse(address) ? new URL(address).protocol : ''

  check(protocol === 'https:' || protocol === 'http:')

  return address
}

function source(value: unknown): QuickQuestionSource {
  const from = fields(value)
  const next = continuation(from.next)

  check(count(from.id) > 0)

  return {
    id: from.id as number,
    title: text(from.title),
    url: webAddress(from.url),
    domain: text(from.domain),
    date: optionalText(from.date),
    reading: oneOf(from.reading, ['found', 'partial', 'consulted']),
    ...(next ? { next } : {}),
  }
}

/** A continued reading. A leftover part cannot count as the whole page. */
export function parseContinuation(value: unknown): QuickQuestionContinuation {
  const from = fields(value)
  const next = continuation(from.next)
  const reading = oneOf(from.reading, ['found', 'partial', 'consulted'])

  check(from.version === 1 && typeof from.text === 'string')

  return {
    version: 1,
    text: from.text as string,
    reading: shownReading(reading, next),
    ...(next ? { next } : {}),
  }
}

export function shownReading(
  reading: QuickQuestionReading,
  next: string | undefined,
): QuickQuestionReading {
  return next && reading === 'consulted' ? 'partial' : reading
}

export function parseAnswer(value: unknown, requestId: string): QuickQuestionAnswer {
  const from = fields(value)
  const sources = list(from.sources).map(source)

  check(from.version === 1 && from.id === requestId)
  check(new Set(sources.map(({ id }) => id)).size === sources.length)

  return {
    version: 1,
    id: requestId,
    text: text(from.text),
    service: optionalText(from.service),
    research: oneOf(from.research, ['off', 'done', 'partial']),
    sources,
  }
}
