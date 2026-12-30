import { botTopicOf } from '../../../shared/mexerica/bot-topics.ts'

import type {
  KeptMessage,
  ListedConversation,
  ReadConversation,
} from '../../../shared/mexerica/kept-chats.ts'

/** Nothing is shown this long after the server last confirmed it. */
export const KEPT_MS = 14 * 24 * 60 * 60 * 1000
export const KEPT_CHATS = 10
export const KEPT_MESSAGES = 30
const MAX_TEXT = 20_000

export type KeptList = { at: number; rows: ListedConversation[] }
export type KeptChat = {
  teamId: string
  sessionId: string
  /** When the server last confirmed that this account may read it. */
  at: number
  openedAt: number
  revision: string | null
  messages: KeptMessage[]
}
export type KeptRecord = {
  lists: Record<string, Record<string, KeptList>>
  chats: KeptChat[]
}

export const emptyRecord = (): KeptRecord => ({ lists: {}, chats: [] })

/** Confirmed in the last 14 days; a date in the future says nothing, so it counts as old. */
export const fresh = (at: number, now: number) => now - at >= 0 && now - at < KEPT_MS

// What a row of the list shows. A field not named here is never written.
const ROW_FIELDS = [
  'sessionId',
  'teamId',
  'title',
  'kind',
  'external',
  'group',
  'avatar',
  'avatarBackground',
  'agentSessionIds',
  'parentSessionId',
  'credentialSource',
  'firstMessage',
  'lastMessage',
  'messageCount',
  'isOwner',
  'readOnly',
  'canManage',
  'canArchive',
  'berga',
  'activitySource',
  'triggerRun',
  'agentRuntime',
  'watching',
  'transcriptUpdatedAt',
  'createdAt',
  'lastActiveAt',
  'lifecycle',
  'listedLifecycle',
  'activitySeq',
  'readSeq',
  'readMarkVersion',
] as const satisfies readonly (keyof ListedConversation)[]

/** The face of an Agent's own chat, which joins it to the Agent's row; never a person's. */
function facesOf({ faces, group }: ListedConversation) {
  const [face] = faces ?? []

  if (group || faces?.length !== 1 || !face?.agent) return undefined
  const { avatar, avatarBackground, provider } = face.agent

  return [{ id: face.id, name: face.name, agent: { avatar, avatarBackground, provider } }]
}

const rowOf = (row: ListedConversation) =>
  Object.fromEntries(
    [
      ...ROW_FIELDS.map((field) => [field, row[field]] as const),
      ['faces', facesOf(row)] as const,
    ].filter(([, value]) => value !== undefined),
  ) as unknown as ListedConversation

/** Reserved, or still kept with a reserved Bot that left it. */
export const closed = (row: ListedConversation) =>
  Boolean(
    row.reservedFromBots ??
    row.externalBotDirect ??
    row.externalBotPrivateRoom ??
    (row as { reservedMemberId?: string }).reservedMemberId,
  )

/** The conversations this one belongs to: its Bot's, the one it came from, the Bots in it. */
const above = (row: ListedConversation) => [
  ...[botTopicOf(row) ?? []].flat(),
  ...(row.parentSessionId ? [row.parentSessionId] : []),
  ...(row.credentialSource ? [row.credentialSource.sessionId] : []),
  ...(row.agentSessionIds ?? []),
]

export const listedRows = (record: KeptRecord, teamId: string, now: number) =>
  Object.values(record.lists[teamId] ?? {}).flatMap((list) =>
    fresh(list.at, now) ? list.rows : [],
  )

/**
 * The rows of a listing that may be written: none that is reserved, nor one that belongs to a
 * conversation not known to be open, as a topic or a chat of a reserved Bot does.
 */
export function rowsToKeep(rows: ListedConversation[], known: ListedConversation[]) {
  const shut = new Set(rows.filter(closed).map((row) => row.sessionId))
  const open = new Set(
    [...known, ...rows].map((row) => row.sessionId).filter((id) => !shut.has(id)),
  )
  let kept = rows.filter((row) => !closed(row))

  for (;;) {
    const next = kept.filter((row) => above(row).every((id) => open.has(id)))

    if (next.length === kept.length) return next.map(rowOf)
    for (const row of kept) if (!next.includes(row)) open.delete(row.sessionId)
    kept = next
  }
}

/** Whether a chat's text may be written: the person's own, or one in their list. */
export function mayKeep(detail: ListedConversation, listed: ListedConversation[]) {
  const open = new Set(listed.map((row) => row.sessionId))

  return (
    !closed(detail) &&
    (detail.isOwner === true || open.has(detail.sessionId)) &&
    above(detail).every((id) => open.has(id))
  )
}

// Parts nobody sees in the chat, so nothing is missing without them.
const UNSEEN = new Set(['data-model-context', 'data-mexerica-turn', 'step-start'])

/** A chat with an Agent holds everyone's posts as `user`; only the reader's own are shown as theirs. */
function roleOf(message: ReadConversation['messages'][number], chat: boolean, readerId: string) {
  const sender = message.metadata?.sender
  const others = sender && (sender.type === 'agent' || (chat && sender.id !== readerId))

  return others ? 'assistant' : message.role
}

export function messagesOf(detail: ReadConversation, readerId: string): KeptMessage[] {
  return detail.messages.slice(-KEPT_MESSAGES).map((message) => {
    const parts = message.parts as { type?: unknown; text?: unknown }[]
    const whole = parts
      .flatMap(({ type, text }) => (type === 'text' && typeof text === 'string' ? [text] : []))
      .join('\n\n')
    const text = whole.slice(0, MAX_TEXT)
    const more =
      text.length < whole.length ||
      parts.some(({ type }) => type !== 'text' && !UNSEEN.has(String(type)))

    return {
      id: message.id,
      role: roleOf(message, detail.kind === 'channel', readerId),
      ...(message.metadata && { author: message.metadata.sender.displayName }),
      ...(message.createdAt && { at: message.createdAt }),
      text,
      ...(more && { more: true as const }),
    }
  })
}

/** The words of a chat go only where its row needs them, and only of a chat kept itself. */
function quiet(row: ListedConversation, kept: Set<string>): ListedConversation {
  const { lastMessage, ...rest } = row

  return {
    ...rest,
    firstMessage: row.title ? '' : row.firstMessage,
    ...(lastMessage && kept.has(row.sessionId) && { lastMessage }),
  }
}

/** Drops what is too old, every chat beyond the ones opened last, and the words of any other. */
export function pruned(record: KeptRecord, now: number): KeptRecord {
  const chats = record.chats
    .filter((chat) => fresh(chat.at, now))
    .sort((a, b) => b.openedAt - a.openedAt)
    .slice(0, KEPT_CHATS)
  const kept = new Set(chats.map((chat) => chat.sessionId))
  const lists = Object.fromEntries(
    Object.entries(record.lists)
      .map(
        ([teamId, byKind]) =>
          [
            teamId,
            Object.fromEntries(
              Object.entries(byKind)
                .filter(([, list]) => fresh(list.at, now))
                .map(([kind, { at, rows }]) => [
                  kind,
                  { at, rows: rows.map((row) => quiet(row, kept)) },
                ]),
            ),
          ] as const,
      )
      .filter(([, byKind]) => Object.keys(byKind).length > 0),
  )

  return { lists, chats }
}
