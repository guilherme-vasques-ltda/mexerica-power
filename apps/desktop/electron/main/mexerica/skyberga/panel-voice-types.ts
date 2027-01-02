// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { PanelVoiceUpdate } from './host-wire.ts'
import type { QuickRunResult } from './quick-runner-types.ts'
import type { SkybergaQuickSettings } from '../../../../src/mexerica/skyberga/quick-preferences.ts'
import type { AsrEngine } from './voice/asr.ts'
import type { LocalVoiceControlAction } from './voice/control.ts'
import type { SkybergaHold } from './hold.ts'
import type { SkybergaWork } from './work.ts'

export type PanelVoiceOptions = {
  asr: AsrEngine
  settings: () => {
    quick: Pick<
      SkybergaQuickSettings,
      'enabled' | 'voiceLocal' | 'voiceContinuous' | 'wakeWord' | 'words' | 'quietMusic'
    >
    listenWhilePointing: boolean
  }
  session: () => { id: string; pointing: boolean } | null
  /** Live has the microphone while it is on. */
  liveOn: () => boolean
  microphone: { granted: () => boolean; ask: () => Promise<boolean> }
  control: (action: LocalVoiceControlAction) => Promise<boolean | void> | boolean | void
  instant: (text: string) => Promise<QuickRunResult> | QuickRunResult
  /** Sends what was said after the wake word, or with the button held, to the conversation. */
  send: (text: string) => void
  show: (update: PanelVoiceUpdate) => void
  used: () => void
  /** Turns what the Mac plays down while the person talks, and back after. */
  quiet?: (on: boolean) => void
  work: Pick<SkybergaWork, 'activity' | 'onActivity' | 'paused'>
  /** The question on the bar, which a spoken yes or no answers. */
  hold?: Pick<SkybergaHold, 'hear' | 'answers' | 'inView'>
  /** `hearsStop` changed. */
  onHearsStop?: () => void
  /** The person began to talk to it: what answers them can get ready. */
  onCalled?: () => void
  /** `turn` changed. */
  onTurn?: () => void
  locale: () => string
  wakeRetryMs?: number
}
