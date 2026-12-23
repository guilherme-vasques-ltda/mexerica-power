// MEP-1574: what the app and the server agree on for a paused turn. The server announces the
// capability first; an old server announces nothing and the app keeps the plain warning.

export type TurnPauseCapabilities = {
  continue: boolean
  cancel: boolean
  reassign: boolean
  /** The server also lists the pauses of a Bot's chat and of a group (MEP-1787). */
  chats: boolean
}

export const NO_TURN_PAUSE_CAPABILITIES: TurnPauseCapabilities = {
  continue: false,
  cancel: false,
  reassign: false,
  chats: false,
}

export type TurnPauseCode = 'repeat' | 'cycle' | 'error'

export type PauseCandidate = { sessionId: string; title: string }

export type TurnPause = {
  id: string
  code: TurnPauseCode
  count: number
  tool: string | null
  candidates: PauseCandidate[]
}

/** The pause of one Bot's turn in a chat: its own conversation decides it, not the chat's. */
export type ChatTurnPause = TurnPause & {
  sessionId: string
  botName: string
  canDecide: boolean
}

/** A Bot whose answers in the chat wait on a pause of elsewhere, of which nothing more is said. */
export type AwayBot = {
  away: true
  id: string
  sessionId: string
  botName: string
  canDecide: false
}

/** What the card asked of the server, in words the card can show. */
export type PauseActionResult =
  'done' | 'already' | 'settled' | 'expired' | 'gone' | 'refused' | 'failed'

export type PauseAction = 'continue' | 'cancel' | 'reassign'

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

/** The card is offered only when the server says the version and every part it needs are true. */
export function parseTurnPauseCapabilities(value: unknown): TurnPauseCapabilities {
  const body = record(record(value)?.turnPause)

  if (!body || typeof body.version !== 'number' || body.version < 1)
    return NO_TURN_PAUSE_CAPABILITIES

  return {
    continue: body.continue === true,
    cancel: body.cancel === true,
    reassign: body.reassign === true,
    chats: body.chats === true,
  }
}

export const offersTurnPause = (capabilities: TurnPauseCapabilities): boolean =>
  capabilities.continue && capabilities.cancel

const CODES: ReadonlySet<string> = new Set(['repeat', 'cycle', 'error'])

/** The open pause of a conversation, or null; anything strange is no pause at all. */
export function parseTurnPause(value: unknown): TurnPause | null {
  const pause = record(record(value)?.pause)

  if (
    pause?.status !== 'paused' ||
    typeof pause.id !== 'string' ||
    typeof pause.code !== 'string' ||
    !CODES.has(pause.code) ||
    typeof pause.count !== 'number' ||
    !Number.isFinite(pause.count)
  )
    return null
  const candidates = Array.isArray(pause.candidates)
    ? pause.candidates.flatMap((entry): PauseCandidate[] => {
        const item = record(entry)

        return item && typeof item.sessionId === 'string' && typeof item.title === 'string'
          ? [{ sessionId: item.sessionId, title: item.title }]
          : []
      })
    : []

  return {
    id: pause.id,
    code: pause.code as TurnPauseCode,
    count: pause.count,
    tool: typeof pause.tool === 'string' ? pause.tool : null,
    candidates,
  }
}

/** The open pauses of a chat; an entry that does not say whose turn it is, is no card. */
function parsePauses(value: unknown): ChatTurnPause[] {
  const list = record(value)?.pauses

  if (!Array.isArray(list)) return []

  return list.flatMap((entry): ChatTurnPause[] => {
    const item = record(entry)
    const pause = parseTurnPause({ pause: item })

    return pause && typeof item?.sessionId === 'string' && item.sessionId
      ? [
          {
            ...pause,
            sessionId: item.sessionId,
            botName: typeof item.botName === 'string' ? item.botName : '',
            canDecide: item.canDecide === true,
          },
        ]
      : []
  })
}

function parseAway(value: unknown): AwayBot[] {
  const list = record(value)?.away

  if (!Array.isArray(list)) return []

  return list.flatMap((entry): AwayBot[] => {
    const item = record(entry)

    return typeof item?.sessionId === 'string' && item.sessionId
      ? [
          {
            away: true,
            id: `away:${item.sessionId}`,
            sessionId: item.sessionId,
            botName: typeof item.botName === 'string' ? item.botName : '',
            canDecide: false,
          },
        ]
      : []
  })
}

/** What a chat shows: its cards, then the Bots that are away, which an older server does not tell. */
export const parseChatTurnPauses = (value: unknown): (ChatTurnPause | AwayBot)[] => [
  ...parsePauses(value),
  ...parseAway(value),
]
