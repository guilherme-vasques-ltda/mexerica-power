// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  BOT_AVATAR_BACKGROUNDS,
  BOT_AVATARS,
  derivedAvatar,
  derivedUpstreamAvatar,
} from '../agent/bot-avatars.ts'
import { isMexeriquinha } from '../agent/mexeriquinhas.ts'
import { isOpenAbProvider } from '../claude-code-preview/runtime-provider.ts'

import type { watcherCanRead } from './watchers'
import type { OpenAbProvider } from '../claude-code-preview/runtime-provider.ts'

export type PushConversation = Parameters<typeof watcherCanRead>[0] & {
  activitySeq?: number
  readSeq?: number
  archivedAt?: Date
  sessionId?: string
  kind?: 'channel'
  /** The managing conversation: for a Bot's Task, the Bot. */
  parentSessionId?: string
  avatar?: string
  avatarBackground?: string
  agentRuntime?: string
  title?: string
  firstMessage?: string
  watcherIds?: string[]
}

export type NotificationIdentity = {
  isBot: boolean
  avatar?: string
  /** The Mexeriquinha the phones draw; `avatar` stays an upstream face for apps without them. */
  mexeriquinha?: string
  background?: string
  provider?: OpenAbProvider
}

/**
 * The face names a push carries. `avatar` is an upstream face, for apps that draw only
 * those: a Mexeriquinha is sent as the upstream face they derive from the id themselves.
 * `mexeriquinha` is the face the Desktop shows: the picked one, or for an upstream name the
 * one the id selects. A photo or an unknown name carries none.
 */
function pushedFace(session: { sessionId?: string; avatar?: string | null }): {
  avatar?: string
  mexeriquinha?: string
} {
  const upstream = BOT_AVATARS.find((avatar) => avatar === session.avatar)
  const id = session.sessionId

  if (upstream) return { avatar: upstream, ...(id ? { mexeriquinha: derivedAvatar(id) } : {}) }
  if (id && session.avatar && isMexeriquinha(session.avatar))
    return { avatar: derivedUpstreamAvatar(id), mexeriquinha: session.avatar }

  return {}
}

/** Canonical Bot identity is a non-channel session with an avatar, as in /:sessionId/bot.
 * A Task carries only its runtime, which iOS draws in place of a face.
 * Runtime must be explicit here; its legacy Claude fallback is not identity evidence. */
export function notificationIdentity(session: {
  sessionId?: string
  kind?: string
  avatar?: string | null
  avatarBackground?: string | null
  agentRuntime?: unknown
}): NotificationIdentity {
  if (session.kind === 'channel') return { isBot: false }

  const provider = isOpenAbProvider(session.agentRuntime) ? { provider: session.agentRuntime } : {}

  if (session.avatar == null) return { isBot: false, ...provider }

  const background = BOT_AVATAR_BACKGROUNDS.find(
    (tint) => tint !== 'none' && tint === session.avatarBackground,
  )

  return {
    isBot: true,
    ...pushedFace(session),
    ...(background ? { background } : {}),
    ...provider,
  }
}
