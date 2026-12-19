// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const isBridgeId = (id: unknown): id is string =>
  typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(id)

export type BridgeLink = {
  id: string
  name: string
  account: string
  provider: 'Grok Bot'
  activation: 'manual'
  /** When the Grok connector last reached the server; null before it ever did, absent on older servers. */
  seenAt?: string | null
  expiresAt?: string
  conversations: {
    channel: string
    kind: 'direct' | 'room'
    paused?: boolean
    /** A message sent here that Grok has not fetched yet. */
    waiting?: boolean
  }[]
}
export type BridgeOp =
  | { kind: 'list' }
  | { kind: 'invite'; name: string; account: string }
  | { kind: 'enroll'; id: string; code: string }
  | { kind: 'attach'; id: string; channel: string; mode: 'direct' | 'room' }
  | { kind: 'ask'; id: string; channel: string; request: string; text: string }
  | { kind: 'pause'; id: string; channel: string; paused: boolean }
  | { kind: 'revoke'; id: string; channel?: string }

export type WindowBotBridgeApi = {
  mexericaBotBridge?: (teamId: string, op: BridgeOp) => Promise<unknown>
}

export function bridgeRequest(teamId: unknown, input: unknown) {
  if (
    typeof teamId !== 'string' ||
    !/^[0-9a-f]{24}$/u.test(teamId) ||
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input)
  )
    throw new Error('Invalid Bot bridge operation')
  const op = input as Record<string, unknown>
  const id = (value: unknown) => {
    if (!isBridgeId(value)) throw new Error('Invalid Bot bridge identifier')

    return value
  }
  const text = (value: unknown, max: number) => {
    if (typeof value !== 'string' || !value.trim() || value.length > max)
      throw new Error('Invalid Bot bridge text')

    return value.trim()
  }
  let body: BridgeOp

  switch (op.kind) {
    case 'list':
      body = { kind: 'list' }
      break
    case 'invite':
      body = { kind: 'invite', name: text(op.name, 80), account: text(op.account, 80) }
      break
    case 'enroll':
      if (typeof op.code !== 'string' || !/^[\w-]{43}$/u.test(op.code))
        throw new Error('Invalid invitation')
      body = { kind: op.kind, id: id(op.id), code: op.code }
      break
    case 'attach':
      if (op.mode !== 'direct' && op.mode !== 'room') throw new Error('Invalid conversation type')
      body = { kind: op.kind, id: id(op.id), channel: id(op.channel), mode: op.mode }
      break
    case 'ask':
      body = {
        kind: op.kind,
        id: id(op.id),
        channel: id(op.channel),
        request: id(op.request),
        text: text(op.text, 4000),
      }
      break
    case 'pause':
      if (typeof op.paused !== 'boolean') throw new Error('Invalid pause state')
      body = { kind: op.kind, id: id(op.id), channel: id(op.channel), paused: op.paused }
      break
    case 'revoke':
      body = {
        kind: op.kind,
        id: id(op.id),
        ...(op.channel === undefined ? {} : { channel: id(op.channel) }),
      }
      break
    default:
      throw new Error('Unknown Bot bridge operation')
  }

  return { path: `/mexerica-bot-bridge/owner/${teamId}`, body }
}

export const externalMention = (id: string) => `bridge:${id}`
export function externalMentionId(value: string) {
  const id = value.startsWith('bridge:') ? value.slice('bridge:'.length) : ''

  return isBridgeId(id) ? id : undefined
}

export function chooseExternalDestination(
  links: BridgeLink[],
  channel: string,
  mentions: readonly string[],
): { link?: BridgeLink; refused: boolean } {
  const directed = [...new Set(mentions.filter((id) => id.startsWith('bridge:')))]
  const direct = links.find((bot) =>
    bot.conversations.some((c) => c.channel === channel && c.kind === 'direct'),
  )
  const linked =
    directed.length === 1 ? links.find((bot) => bot.id === externalMentionId(directed[0]!)) : direct
  const grant = linked?.conversations.find((c) => c.channel === channel)

  if (
    directed.length &&
    (directed.length !== 1 ||
      mentions.some((id) => !id.startsWith('bridge:')) ||
      (direct && linked?.id !== direct.id) ||
      !grant)
  )
    return { refused: true }
  if (grant?.paused) return { refused: true }

  return { link: linked && grant ? linked : undefined, refused: false }
}
