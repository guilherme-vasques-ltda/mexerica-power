// Whether a Bot may start a conversation (MEP-1769), as the server keeps it for the signed-in person.
export const initiativePath = (botId: string) =>
  `/mexerica-initiative/bots/${encodeURIComponent(botId)}`

const RESULTS = ['spoke', 'quiet', 'failed'] as const

export type InitiativeDecision = {
  at: string
  result: (typeof RESULTS)[number]
  reason: string | null
}

export type BotInitiative = {
  supported: true
  /** False without a private chat between the person and the Bot: it has nowhere to speak. */
  available: boolean
  /** Why it is not available. False from a server that does not say. */
  deletionPending: boolean
  enabled: boolean
  /** Minutes after midnight. */
  quietStart: number
  quietEnd: number
  /** Null until the person first chooses. */
  timeZone: string | null
  /** When it turned itself off for lack of answers. */
  turnedOffAt: string | null
  limits: { perBot: number; perPerson: number; asksPerBot: number; ignored: number }
  /** Newest first. */
  decisions: InitiativeDecision[]
}

export type InitiativeChange = {
  enabled?: boolean
  quietStart?: number
  quietEnd?: number
  timeZone: string
}

export type InitiativeTest =
  | { result: 'nothing' | 'limit' }
  | { result: 'quiet'; reason: string }
  | { result: 'speak'; reason: string; message: string }

export type BotInitiativeRequest =
  | { type: 'read'; botId: string }
  | { type: 'set'; botId: string; change: InitiativeChange }
  | { type: 'test'; botId: string }

export type BotInitiativeWindowApi = {
  /** `supported: false` from an older server, or for a Bot that is not the person's. */
  mexericaBotInitiative(
    request: Exclude<BotInitiativeRequest, { type: 'test' }>,
  ): Promise<BotInitiative | { supported: false }>
  mexericaBotInitiative(
    request: Extract<BotInitiativeRequest, { type: 'test' }>,
  ): Promise<InitiativeTest>
}

const unreadable = () => new Error('Unexpected answer about a Bot starting conversations')
const record = (value: unknown) => (value ?? {}) as Record<string, unknown>
const textOrNull = (value: unknown) => (typeof value === 'string' ? value : null)

function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw unreadable()

  return value
}

function flag(value: unknown): boolean {
  if (typeof value !== 'boolean') throw unreadable()

  return value
}

/** An answer this app cannot read fails; it never reads as off. */
export function readBotInitiative(value: unknown): BotInitiative {
  const sent = record(value)
  const limits = record(sent.limits)

  return {
    supported: true,
    available: flag(sent.available),
    deletionPending: sent.deletionPending === true,
    enabled: flag(sent.enabled),
    quietStart: count(sent.quietStart),
    quietEnd: count(sent.quietEnd),
    timeZone: textOrNull(sent.timeZone),
    turnedOffAt: textOrNull(sent.turnedOffAt),
    limits: {
      perBot: count(limits.perBot),
      perPerson: count(limits.perPerson),
      asksPerBot: count(limits.asksPerBot),
      ignored: count(limits.ignored),
    },
    decisions: (Array.isArray(sent.decisions) ? sent.decisions : []).flatMap((item: unknown) => {
      const { at, result, reason } = record(item)
      const known = RESULTS.find((one) => one === result)

      return known && typeof at === 'string' && !Number.isNaN(Date.parse(at))
        ? [{ at, result: known, reason: textOrNull(reason) }]
        : []
    }),
  }
}

export function readInitiativeTest(value: unknown): InitiativeTest {
  const { result, reason, message } = record(value)

  if (result === 'nothing' || result === 'limit') return { result }
  if (typeof reason !== 'string') throw unreadable()
  if (result === 'quiet') return { result, reason }
  if (result === 'speak' && typeof message === 'string') return { result, reason, message }
  throw unreadable()
}

/** Why the Bot wrote first, on a message it started; written by the server alone. */
export function initiativeMarkOf(metadata: { source?: unknown; initiative?: unknown }): {
  initiative?: { reason: string }
} {
  const { reason } = record(metadata.initiative)

  return metadata.source === 'agent.thread' && typeof reason === 'string' && reason
    ? { initiative: { reason } }
    : {}
}
