// The pauses of Live that this Mac's microphone or sound causes. Where System Settings has the way
// out, the first button opens that very list.
import type { SkyKey } from './copy.ts'

/** What a button inside a Live notice asks for. The panel reports it; nothing happens alone. */
export type LiveAction =
  | 'continue'
  | 'unmute'
  | 'raiseCap'
  | 'openSettings'
  | 'openScreenSettings'
  | 'openMicSettings'
  | 'openSoundSettings'
  | 'end'

export type PauseCopy = { title: SkyKey; line: SkyKey; actions: LiveAction[] }

const MAC_SETTINGS: readonly LiveAction[] = [
  'openScreenSettings',
  'openMicSettings',
  'openSoundSettings',
]

/** Main opens the list of System Settings that belongs to the pause it is in. */
export const opensMacSettings = (action: LiveAction) => MAC_SETTINGS.includes(action)

export const MIC_PERMISSION = {
  title: 'Live paused: microphone permission',
  line: 'Check microphone access for Mexerica in System Settings › Privacy & Security.',
  actions: ['openMicSettings', 'continue', 'end'],
} satisfies PauseCopy
export const MIC_UNAVAILABLE = {
  title: 'Live paused: microphone not available',
  line: 'Check the input device in System Settings › Sound, then try again.',
  actions: ['openSoundSettings', 'continue', 'end'],
} satisfies PauseCopy
export const AUDIO_FAILED = {
  title: 'Live paused: audio failed on this Mac',
  line: 'Try again. If audio still fails, quit and reopen Mexerica.',
  actions: ['continue', 'end'],
} satisfies PauseCopy
