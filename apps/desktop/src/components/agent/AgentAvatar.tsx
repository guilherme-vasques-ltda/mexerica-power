// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useAgentAvatarBackground, useAgentAvatarPick } from '../../lib/agentAvatarChoices'
import { trustedAvatarURL } from '../../lib/avatarUrl'
import { botAvatarBackground, botAvatarBackgroundColor } from '../../lib/botAvatarBackgrounds'
import { MexeriquinhaImage } from '../../mexerica/MexeriquinhaImage'
import { mexeriquinhaArt } from '../../mexerica/mexeriquinhas'
import { useMexeriquinhaState } from '../../mexerica/useMexeriquinhaState'

import { AgentProviderIcon } from './panel/icons'

import type { MexeriquinhaState } from '../../mexerica/mexeriquinhaState'
import type { AgentProvider } from '../../types/runtime'

/**
 * A Bot wears its face; a Task (no avatar) shows its Runtime's icon. The face
 * stays stable when the title or Runtime changes. Unless it is an uploaded photo,
 * the face is a Mexeriquinha whose frame follows the agent's runtime state.
 */
export function AgentAvatar({
  agentId,
  avatar,
  avatarBackground,
  provider,
  runtimeId,
  size = 24,
  sidebar = false,
  animated = false,
  face = true,
  showBadge = true,
  looping = false,
  still = false,
}: {
  agentId: string
  /** The picked avatar as last fetched; a newer pick seen anywhere in the app wins. */
  avatar?: string
  /** The tint its face sits on, as last fetched; like `avatar`, a newer one seen in the app wins. */
  avatarBackground?: string
  provider?: AgentProvider | null
  /** The runtime when known, so a Connect your AI card wears its own mark as the badge too. */
  runtimeId?: string
  size?: number
  sidebar?: boolean
  /** Cycles the frames of this agent's state, as the Bots list does. Elsewhere the face holds the state's first frame; hover still blinks a free one. */
  animated?: boolean
  /** False: only the Runtime icon, in main's sidebar box (a Tasks row). */
  face?: boolean
  /** False inside a group chat's cluster, whose faces carry no badge. */
  showBadge?: boolean
  /** Cycles the working frames regardless of this agent's own turn (a Bot whose sub-agent works, a typing row). */
  looping?: boolean
  /** Next to a message already sent: the free face, whatever the agent is doing now. */
  still?: boolean
}) {
  const seen = useAgentAvatarPick(agentId)
  const picked = face ? (seen === undefined ? avatar : seen) : undefined
  const seenBackground = useAgentAvatarBackground(agentId)
  const background = seen === undefined ? avatarBackground : seenBackground
  const tint = botAvatarBackground(background)
  // Next to a sent message the face is free whatever the agent does: no need to follow it.
  const motion = faceMotion(useMexeriquinhaState(agentId, !still), {
    still,
    looping,
    // The Bots list (a sidebar face) moves, as does a face asked to.
    moving: animated || sidebar,
  })
  const uploaded = trustedAvatarURL(picked)
  // A face takes the Bots list's 36px; a Runtime icon a Tasks row's 22px.
  const sidebarSize = face ? 36 : 22
  const box = sidebar ? sidebarSize : size
  const badgeSize = runtimeBadgeSize(box) + 2
  const artworkScale = 1 / 1.18
  // Center the badge on the lower-right arc, including on uploaded circular photos.
  const badgeInset = (box - badgeSize) / 2 - box / Math.sqrt(8)
  const runtime = (
    <AgentProviderIcon
      provider={provider}
      runtimeId={runtimeId}
      style={{ width: '100%', height: '100%' }}
    />
  )

  return (
    <span
      aria-hidden="true"
      className="relative inline-flex shrink-0 items-center justify-center align-middle"
      style={{ width: box, height: box }}
    >
      {picked ? (
        <>
          {uploaded ? (
            <img
              data-public-media=""
              src={uploaded}
              alt=""
              className="absolute left-0 top-0 rounded-full object-cover"
              style={{ width: box, height: box }}
            />
          ) : (
            <>
              {/* Only a picked tint: behind the character, unclipped, so a head may break out of it. */}
              {tint !== 'none' && (
                <span
                  data-avatar-background={tint}
                  className="absolute left-0 top-0 rounded-full"
                  style={{ width: box, height: box, background: botAvatarBackgroundColor(tint) }}
                />
              )}
              <MexeriquinhaImage
                art={mexeriquinhaArt(agentId, picked)}
                state={motion.state}
                animate={motion.animate}
                blinkOnHover
                size={box}
                className="absolute left-0 top-0 object-contain"
                style={{ width: box, height: box, scale: artworkScale }}
              />
            </>
          )}
          {showBadge && provider && (
            <AgentRuntimeBadge
              provider={provider}
              runtimeId={runtimeId}
              size={badgeSize}
              inset={badgeInset}
            />
          )}
        </>
      ) : (
        <span className="inline-flex size-4">{runtime}</span>
      )}
    </span>
  )
}

/**
 * The frame a face shows and whether it cycles. Next to a sent message it is free and still;
 * `looping` (a sub-agent at work, a typing row) works unless something asks for attention.
 */
function faceMotion(
  own: MexeriquinhaState,
  { still, looping, moving }: { still: boolean; looping: boolean; moving: boolean },
): { state: MexeriquinhaState; animate: boolean } {
  if (still) return { state: 'livre', animate: false }
  const idle = own === 'livre' || own === 'dormindo'

  return { state: looping && idle ? 'trabalhando' : own, animate: moving || looping }
}

/**
 * The runtime disc keeps to about a third of the face, as on the Bots list's 36px faces, so a
 * large face does not wear a speck. Up to 36px it keeps the 9px and 12px it always had.
 */
function runtimeBadgeSize(face: number): number {
  return face <= 24 ? 9 : Math.max(12, Math.round(face / 3))
}

/** Decorative runtime disc on a Bot's face. */
function AgentRuntimeBadge({
  provider,
  runtimeId,
  size,
  inset,
}: {
  provider: AgentProvider
  runtimeId?: string
  size: number
  inset: number
}) {
  return (
    <span
      aria-hidden="true"
      data-runtime-badge=""
      className="absolute flex items-center justify-center rounded-full bg-main p-px text-secondary"
      style={{ width: size, height: size, right: inset, bottom: inset }}
    >
      <AgentProviderIcon
        provider={provider}
        runtimeId={runtimeId}
        style={{ width: '100%', height: '100%' }}
      />
    </span>
  )
}
