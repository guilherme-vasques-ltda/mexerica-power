// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AgentProvider } from '../types/runtime'

/** A member a chat's icon shows (up to two, whoever spoke last first): a person, or an agent by its session. */
export type ChannelFace = {
  id: string
  name: string
  avatarURL?: string
  agent?: { avatar?: string; avatarBackground?: string; provider?: AgentProvider }
}

/** What makes a person an agent: the face it shows, whether this viewer may take it out, and
 *  whether it can reply now. */
export type AgentFace = {
  avatar?: string
  /** The tint a Bot's face sits on, e.g. `sky`. Absent: none. */
  avatarBackground?: string
  provider?: AgentProvider
  inactiveGuest?: true
  mentionModes?: true
  callOnly?: true
  removable?: boolean
  presence?: BotPresence
}

/** An agent in a channel: its session, which is the agent. */
export type ChannelAgent = AgentFace & {
  runtimeState?: import('../lib/runtimeExecution').RuntimeExecution
  sessionId: string
  title: string
  /** What the Bot does, in its owner's words. Older servers omit it. */
  role?: string
  ownerId: string
  ownerName?: string
  externalLinkId?: string
  groupPause?: { paused: boolean; canPause: boolean }
  groupLead?: true
}

/** Whether an agent can reply now, as the server works it out (#3308). */
export type BotPresence =
  | { state: 'online' }
  | { state: 'busy' }
  | {
      state: 'offline'
      reason:
        | 'owner_removed'
        | 'runtime_deleted'
        | 'runtime_disabled'
        | 'computer_offline'
        | 'agent_unavailable'
        | 'sign_in_required'
        | 'usage_limit'
      resetsAt?: string
    }
