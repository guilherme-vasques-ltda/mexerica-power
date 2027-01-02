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
  /** Words were heard, and not yet the end of them. */
  let begun = false
  let saying = new Set<string>()
  let tail: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<Parameters<AsrEngine['onEvent']>[0]>()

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
        // What the person had begun to say was forgotten with it, so that turn is over.
        if (begun) for (const listener of listeners) listener({ type: 'final', text: '' })
        begun = false
        tail = setTimeout(() => {
          deaf = false
          if (event === 'end') answered()
        }, FORGET_MS)
      }, tailMs)
  }
  const off = speech.onEvent(follow)

  return {
    ...asr,
    onEvent(listener) {
      listeners.add(listener)
      const off = asr.onEvent((event) => {
        if (event.type !== 'partial' && event.type !== 'final') return listener(event)
        if (!deaf) {
          begun = event.type === 'partial' || !event.text

          return listener(event)
        }
        const last = voiceWords(event.text).at(-1)

        if (last && hushes(last) && !saying.has(last)) speech.stop()
      })

      return () => {
        listeners.delete(listener)
        off()
      }
    },
    dispose() {
      clearTimeout(tail)
      off()
    },
  }
}
