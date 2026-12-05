import type { CallBridge } from './operator.ts'
import type { VoiceProvider } from '../contract'
import type { RealtimeChoice } from '../realtime-contract'

/** What a live call shows of itself, and what it is started with. */

export type CallPhase = 'connecting' | 'listening' | 'speaking' | 'ending' | 'ended' | 'failed'

export type CallState = {
  sessionId: string
  phase: CallPhase
  muted: boolean
  /** The Bot is working on something the call sent. */
  botWorking: boolean
  /** Why the call ended on its own, for the person to read. */
  endedBecause?: 'limit' | 'silence' | 'dropped' | 'failed'
  error?: unknown
}

export type CallOptions = {
  sessionId: string
  provider: VoiceProvider
  choice: RealtimeChoice
  language: string
  bridge: CallBridge
  onChange: (state: CallState) => void
}
