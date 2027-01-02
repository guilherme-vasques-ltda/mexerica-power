import type { Pace } from '../../../../shared/mexerica/voice/bot-voice-areas'
import type { EndReason, RelayCallRequest } from '../relay-contract'

/** What a live call shows of itself. */
export type CallPhase = 'connecting' | 'live' | 'ended'

/** Why a call ended: the server's code, or the microphone that would not open here or went away. */
export type CallEnd = EndReason | 'other' | 'microphone' | 'microphone_missing'

/** The pace in use, the one just asked for, and whether the last one asked for was not taken. */
export type CallPace = { current: Pace; asked?: Pace; refused?: true }

export type CallState = {
  sessionId: string
  teamId?: string
  destination?: string
  provider: RelayCallRequest['provider']
  phase: CallPhase
  muted: boolean
  /** Only while this call can change its pace. */
  pace?: CallPace
  /** The server warned the call ends soon, and why. */
  ending?: { reason: EndReason | 'other'; inSeconds: number }
  /** An approval card waits in the conversation: the person sees it in the app. */
  card: boolean
  ended?: CallEnd
  /** The call could not start: a server refusal the toast reads by its code. */
  error?: unknown
}
