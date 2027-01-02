// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Gathers what is true right now into the one state of Skyberga.
import { workInCourse } from '../../../../../../../packages/skyberga/src/bar.ts'
import { voiceStateOf } from '../../../../../../../packages/skyberga/src/voice-state.ts'

import type { LiveNow } from '../../../../../../../packages/skyberga/src/bar.ts'
import type { VoiceFacts } from '../../../../../../../packages/skyberga/src/voice-state.ts'
import type { SkybergaHold } from '../hold.ts'
import type { PanelReply } from '../host-wire.ts'
import type { SkybergaWork } from '../work.ts'
import type { Speech } from './speech.ts'

/** What only the voice on this Mac knows. */
export type OwnVoice = Pick<
  VoiceFacts,
  'mic' | 'turn' | 'until' | 'reason' | 'callable' | 'missing'
>
type Session = {
  hold: Pick<SkybergaHold, 'current'>
  work: Pick<SkybergaWork, 'activity' | 'paused'>
  chat: { current: () => PanelReply | null }
  speech: Pick<Speech, 'speaking' | 'saying'>
}

const NO_VOICE: OwnVoice = {
  mic: false,
  turn: null,
  until: null,
  reason: null,
  callable: false,
  missing: null,
}

export function voiceNow(
  { hold, work, chat, speech }: Session,
  live: LiveNow | null,
  own: OwnVoice = NO_VOICE,
) {
  const activity = work.activity()
  const reply = chat.current()
  const answering = reply?.status === 'working'
  const busy = workInCourse(activity)
  /** The answer is ready and its voice is about to come out. */
  const clearing = speech.saying() !== null && !speech.speaking()
  const before = answering && !reply.text && !busy ? 'understanding' : null

  return voiceStateOf({
    ...own,
    asking: hold.current() !== null || activity.needs !== null || live === 'needs',
    paused: work.paused(),
    speaking: speech.speaking() || live === 'speaking',
    mic: own.mic || live === 'listening' || live === 'speaking',
    turn: live === 'listening' ? 'listening' : (own.turn ?? before),
    working: busy || answering || clearing,
  })
}
