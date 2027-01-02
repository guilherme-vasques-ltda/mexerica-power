// What the voice of this Mac says in the pill. Main works its state out from facts, in one order, and
// what waits for the person or is paused is already in the bar before it gets here.
import type { VoiceState } from '../../../../../packages/skyberga/src/voice-state.ts'
import type { Part } from './bar-part.ts'
import type { SkyKey } from './copy.ts'

type Say = (key: SkyKey, vars?: Record<string, string>) => string

const TURN = {
  speaking: 'Speaking',
  listening: 'Listening',
  understanding: 'Understanding',
} as const
const MISSING = {
  microphone: 'Microphone',
  speech: 'Speech recognition',
  accessibility: 'Accessibility',
  screen: 'Screen Recording',
} as const
/** Called by any of its own names, the one suggested is the one the Mac hears best. */
const OWN_NAMES = ['skyberga', 'berga']

/** `name` is the word the person chose to call it by. */
export function voicePart(part: Part, voice: VoiceState | undefined, name: string, say: Say): Part {
  if (!voice) return part
  const { state } = voice
  const rests = part.phase === 'ready'

  if (state === 'speaking' || state === 'listening' || state === 'understanding') {
    // A voice is heard over the work in course. Thinking about what was said is not.
    if (!rests && (part.phase !== 'working' || state === 'understanding')) return part

    return {
      ...part,
      mascot: 'livre',
      phase: state,
      tone: 'brand',
      running: true,
      title: say(TURN[state]),
      detail: !rests ? part.detail : state === 'listening' ? say('Go ahead.') : null,
    }
  }
  if (!rests) return part
  if (state === 'sleeping') {
    const own = OWN_NAMES.includes(name.toLowerCase())

    return {
      ...part,
      mascot: 'dormindo',
      phase: state,
      title: say('Sleeping'),
      detail: say('Say “{name}”.', { name: own ? say('Hey, Berga') : name }),
    }
  }
  if (state === 'mic-off')
    return {
      ...part,
      phase: state,
      title: say('Microphone off'),
      detail: say('You can still type.'),
    }
  if (state === 'blocked')
    return {
      ...part,
      mascot: 'precisa-resposta',
      phase: state,
      tone: 'warning',
      title: say('Permission missing'),
      detail: voice.missing ? say(MISSING[voice.missing]) : null,
    }

  return part
}
