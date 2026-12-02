// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BOT_AVATAR_BACKGROUNDS, BOT_AVATARS, derivedUpstreamAvatar } from '../agent/bot-avatars.ts'
import { isMexeriquinha } from '../agent/mexeriquinhas.ts'
import { isOpenAbProvider } from '../claude-code-preview/runtime-provider.ts'

import type { watcherCanRead } from './watchers'
import type { OpenAbProvider } from '../claude-code-preview/runtime-provider.ts'

export type PushConversation = Parameters<typeof watcherCanRead>[0] & {
  sessionId?: string
  kind?: 'channel'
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
  background?: string
  provider?: OpenAbProvider
}

/**
 * The face name a push carries. iOS and Android draw only the upstream faces, so a
 * Mexeriquinha is sent as the upstream face they derive from the id themselves, as
 * every new Bot's face showed before. A photo or an unknown name carries none.
 */
function pushedFace(session: { sessionId?: string; avatar?: string | null }): { avatar?: string } {
  const upstream = BOT_AVATARS.find((avatar) => avatar === session.avatar)

  if (upstream) return { avatar: upstream }
  if (session.sessionId && isMexeriquinha(session.avatar))
    return { avatar: derivedUpstreamAvatar(session.sessionId) }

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
