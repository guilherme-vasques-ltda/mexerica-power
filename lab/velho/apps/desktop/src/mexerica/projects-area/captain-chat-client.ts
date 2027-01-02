// The person's side chat with a Capy captain, read and sent as them; what comes back is data.
export type ChatCaptain = {
  id: string
  name: string
  face?: string
  status: 'working' | 'waiting' | 'idle' | 'failed'
  needsYou: boolean
  ask?: string
}
export type ChatLine = {
  id: string
  from: 'person' | 'captain'
  author?: string
  text: string
  at: string | null
}
export type ChatPage = {
  messages: ChatLine[]
  older: string | null
  newer: string | null
  partial: boolean
}

const STATUSES = new Set(['working', 'waiting', 'idle', 'failed'])
const text = (value: unknown, max: number) =>
  typeof value === 'string' && value.trim() ? value.slice(0, max) : undefined
const cursor = (value: unknown) =>
  typeof value === 'string' && /^[\w-]{1,64}$/u.test(value) ? value : null

function captain(value: unknown): ChatCaptain | null {
  const raw = value as Record<string, unknown> | null
  const id = text(raw?.id, 191)

  if (!raw || !id || !STATUSES.has(String(raw.status))) return null
  const face = text(raw.face, 16)
  const ask = text(raw.ask, 2000)

  return {
    id,
    name: text(raw.name, 60) ?? 'Capy',
    ...(face ? { face } : {}),
    status: raw.status as ChatCaptain['status'],
    needsYou: raw.needsYou === true,
    ...(ask ? { ask } : {}),
  }
}

function line(value: unknown): ChatLine | null {
  const raw = value as Record<string, unknown> | null
  const id = text(raw?.id, 64)
  const body = text(raw?.text, 8000)

  if (!raw || !id || !body || (raw.from !== 'person' && raw.from !== 'captain')) return null
  const author = text(raw.author, 60)

  return {
    id,
    from: raw.from,
    ...(author ? { author } : {}),
    text: body,
    at: text(raw.at, 40) ?? null,
  }
}

export async function readCaptains(teamId: string, id: string): Promise<ChatCaptain[]> {
  const value = (await window.api.mexericaPlugins(teamId, { kind: 'captains', id })) as unknown
  const list = (value as { captains?: unknown } | null)?.captains

  return Array.isArray(list) ? list.flatMap((item) => captain(item) ?? []) : []
}

export async function readCaptainChat(
  teamId: string,
  id: string,
  captainId: string,
  at: { before?: string; after?: string } = {},
): Promise<ChatPage> {
  const value = (await window.api.mexericaPlugins(teamId, {
    kind: 'captainMessages',
    id,
    captain: captainId,
    ...at,
  })) as Record<string, unknown> | null
  const messages = Array.isArray(value?.messages) ? value.messages : []

  return {
    messages: messages.flatMap((item: unknown) => line(item) ?? []),
    older: cursor(value?.older),
    newer: cursor(value?.newer),
    partial: value?.partial === true,
  }
}

export const sendToCaptain = (
  teamId: string,
  id: string,
  captainId: string,
  message: string,
  clientKey: string,
) =>
  window.api.mexericaPlugins(teamId, {
    kind: 'captainSend',
    id,
    captain: captainId,
    text: message,
    clientKey,
  })

export const stopCaptain = (teamId: string, id: string, captainId: string) =>
  window.api.mexericaPlugins(teamId, { kind: 'captainStop', id, captain: captainId })

/** Merges pages by message id, oldest first, as they were read. */
export function mergeLines(current: ChatLine[], next: ChatLine[], older = false): ChatLine[] {
  const seen = new Set(current.map((item) => item.id))
  const fresh = next.filter((item) => !seen.has(item.id))

  return older ? [...fresh, ...current] : [...current, ...fresh]
}
