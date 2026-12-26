// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { LiveFault } from './live-transport.ts'
import type { LivePauseReason } from '../../../../../../packages/skyberga/src/v1.4.ts'

export const AUDIO_PAUSES = {
  live_mic_permission_denied: 'mic_permission',
  live_mic_unavailable: 'mic_unavailable',
  live_audio_failed: 'audio_failed',
} as const satisfies Record<string, LivePauseReason>
export type AudioError = keyof typeof AUDIO_PAUSES

export class LiveAudioFault extends LiveFault {
  readonly reason: (typeof AUDIO_PAUSES)[AudioError]
  constructor(code: AudioError) {
    super(code)
    this.reason = AUDIO_PAUSES[code]
  }
}
