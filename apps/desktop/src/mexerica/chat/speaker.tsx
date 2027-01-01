import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { t } from '../../i18n'

import type { AgentProvider } from '../../types/runtime'

/** Who answers in a chat that says so by each answer and in the message box. */
export type ChatSpeaker = {
  id: string
  name: string
  avatar?: string
  avatarBackground?: string
  provider?: AgentProvider
  /** Whom a message is addressed to, when not the speaker by name. */
  to?: string
}

export function SpeakerFace({
  speaker: { id, avatar, avatarBackground, provider },
  size,
  typing = false,
}: {
  speaker: ChatSpeaker
  size: number
  typing?: boolean
}) {
  return (
    <AgentAvatar
      agentId={id}
      avatar={avatar}
      avatarBackground={avatarBackground}
      provider={provider}
      size={size}
      showBadge={false}
      still={!typing}
      looping={typing}
    />
  )
}

/** In the message box: who answers what is being written. */
export function SpeakerHint({ speaker }: { speaker: ChatSpeaker }) {
  const [before, after] = t('Who answers: {name}', { name: '\0' }).split('\0')

  return (
    <span className="flex min-w-0 flex-1 items-center gap-2 ps-1 text-[12px] text-secondary">
      <SpeakerFace speaker={speaker} size={20} />
      <span className="min-w-0 truncate">
        {before}
        <span className="font-semibold text-main">{speaker.name}</span>
        {after}
      </span>
    </span>
  )
}
