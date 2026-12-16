import type { AgentProvider } from '../types/runtime'

/** A member a chat's icon shows (up to two, whoever spoke last first): a person, or an agent by its session. */
export type ChannelFace = {
  id: string
  name: string
  avatarURL?: string
  agent?: { avatar?: string; avatarBackground?: string; provider?: AgentProvider }
}

export type ChannelGuide = {
  guide: string
  guideRevision: number
  canEdit: boolean
  maxLength: number
}

export type UpdateChannelGuide = Pick<ChannelGuide, 'guide' | 'guideRevision'>
