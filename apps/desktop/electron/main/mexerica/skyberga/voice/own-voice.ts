// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Keeps Skyberga from hearing itself. While its voice is out, what the microphone writes is thrown
// away, except a word that tells it to stop and that it is not saying itself.
import { hushes, voiceWords } from './hush.ts'

import type { AsrEngine } from './asr.ts'
import type { Speech, SpeechEvent } from './speech.ts'

/** The sound of the last word is still in the room, and in the recognizer, for this long. */
const TAIL_MS = 300
/** What the recognizer had already written when it was told to forget is still on its way. */
const FORGET_MS = 100

export function withoutOwnVoice(
  asr: AsrEngine,
  speech: Pick<Speech, 'saying' | 'stop' | 'onEvent'>,
  /** It said everything, and the microphone is the person's again. */
  answered: () => void = () => {},
  tailMs = TAIL_MS,
): AsrEngine & { dispose: () => void } {
  let deaf = false
  let saying = new Set<string>()
  let tail: ReturnType<typeof setTimeout> | undefined

  const follow = ({ event }: SpeechEvent) => {
    const text = speech.saying()

    clearTimeout(tail)
    if (text !== null) {
      deaf = true
      saying = new Set(voiceWords(text))
    } else if (deaf)
      tail = setTimeout(() => {
        // What it wrote of its own voice never becomes the start of what the person says next.
        asr.forget?.()
        tail = setTimeout(() => {
          deaf = false
          if (event === 'end') answered()
        }, FORGET_MS)
      }, tailMs)
  }
  const off = speech.onEvent(follow)

  return {
    ...asr,
    onEvent: (listener) =>
      asr.onEvent((event) => {
        if (!deaf || (event.type !== 'partial' && event.type !== 'final')) return listener(event)
        const last = voiceWords(event.text).at(-1)

        if (last && hushes(last) && !saying.has(last)) speech.stop()
      }),
    dispose() {
      clearTimeout(tail)
      off()
    },
  }
}
