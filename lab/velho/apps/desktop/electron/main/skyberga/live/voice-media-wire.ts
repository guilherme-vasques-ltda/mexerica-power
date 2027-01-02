// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const VOICE_MEDIA_URL = 'app://skyberga-live-media/index.html'
export const VOICE_MEDIA_ORIGIN = 'app://skyberga-live-media'
export const VOICE_MEDIA_EVENT = 'skyberga:voice-media:event'
export const VOICE_MEDIA_CONTROL = 'skyberga:voice-media:control'
export const VOICE_CLOSE_MS = 750
export const VOICE_LEASE_MS = 15_000

export type PcmCommand =
  | { type: 'play'; bytes: Uint8Array; id: number }
  | { type: 'flush'; id: number }
  | { type: 'mute'; value: boolean; id: number }

export type PcmEvent =
  | { type: 'ready' | 'mic_denied' | 'failed' | 'voice' }
  | { type: 'drained' | 'flushed'; id: number }
  | { type: 'audio'; bytes: Uint8Array; id: number }

export type VoiceMediaControl =
  | { type: 'answer'; sdp: string }
  | { type: 'activate' | 'renew'; remainingMs: number }
  | { type: 'interrupt' | 'close' }

export type VoiceMediaEvent =
  | { type: 'offer'; sdp: string }
  | { type: 'ready' | 'failed' | 'mic_denied' | 'closed' | 'finished' }
  | { type: 'speaking'; value: boolean }
  | { type: 'caption'; speaker: 'user' | 'model'; text: string }
