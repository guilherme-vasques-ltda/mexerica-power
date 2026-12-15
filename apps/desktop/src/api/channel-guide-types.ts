import type { AgentProvider } from '../types/runtime'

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
