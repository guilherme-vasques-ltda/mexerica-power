// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Keeps Skyberga from hearing itself. While its voice is out, what the microphone writes is thrown
// away, except a word that tells it to stop and that it is not saying itself.
import { hushes, voiceWords } from './hush.ts'
import { lettersApart } from './wake.ts'

import type { AsrEngine, AsrEvent } from './asr.ts'
import type { Speech, SpeechEvent } from './speech.ts'

/** The sound of the last word is still in the room, and in the recognizer, for this long. */
const TAIL_MS = 300
/** What the recognizer had already written when it was told to forget is still on its way. */
const FORGET_MS = 100

/** One of its own words, even written a little differently. */
const isOwn = (word: string, own: ReadonlySet<string>) =>
  own.has(word) ||
  (word.length > 3 &&
    [...own].some(
      (said) =>
        said.length > 3 &&
        (word.includes(said) || said.includes(word) || lettersApart(word, said) < 2),
    ))

export function withoutOwnVoice(
  asr: AsrEngine,
  speech: Pick<Speech, 'saying' | 'stop' | 'onEvent'> & Partial<Pick<Speech, 'takeOver'>>,
  /** It said everything, and the microphone is the person's again. */
  answered: () => void = () => {},
  tailMs = TAIL_MS,
): AsrEngine & { dispose: () => void } {
  let deaf = false
  /** Words were heard, and not yet the end of them. */
  let begun = false
  let saying = new Set<string>()
  /** Somebody talked over it: what they say may come with the last words of its voice in front. */
  let echoed = false
  let tail: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<Parameters<AsrEngine['onEvent']>[0]>()

  const follow = ({ event }: SpeechEvent) => {
    const text = speech.saying()

    clearTimeout(tail)
    if (text !== null) {
      deaf = true
      echoed = false
      saying = new Set(voiceWords(text))
    } else if (deaf) {
      const over = event === 'cancelled' ? speech.takeOver?.() : undefined

      if (over) asr.forget?.(over)
      // Every part left tells its own end.
      if (over || echoed) {
        echoed = true
        tail = setTimeout(() => {
          endBegun()
          deaf = false
        }, FORGET_MS)

        return
      }
      tail = setTimeout(() => {
        // What it wrote of its own voice never becomes the start of what the person says next.
        asr.forget?.()
        endBegun()
        tail = setTimeout(() => {
          deaf = false
          if (event === 'end') answered()
        }, FORGET_MS)
      }, tailMs)
    }
  }

  /** What the person had begun to say was forgotten with its voice, so that turn is over. */
  function endBegun() {
    if (begun) for (const listener of listeners) listener({ type: 'final', text: '' })
    begun = false
  }
  /** Its own words in front are not the person's, and never count as its name. */
  function withoutEcho(event: Extract<AsrEvent, { type: 'partial' | 'final' }>) {
    const words = event.text.split(/\s+/).filter(Boolean)
    const first = words.findIndex((word) => !isOwn(voiceWords(word).join(''), saying))
    const own = first < 0 ? words.length : first
    const text = words.slice(own).join(' ')

    if (event.type === 'partial') return { ...event, text }
    // Every listener hears this one the same way.
    queueMicrotask(() => {
      echoed = false
    })

    return { ...event, text, ...(event.alone && { alone: event.alone.map((at) => at - own) }) }
  }
  const off = speech.onEvent(follow)

  return {
    ...asr,
    onEvent(listener) {
      listeners.add(listener)
      const off = asr.onEvent((event) => {
        if (event.type !== 'partial' && event.type !== 'final') return listener(event)
        if (!deaf) {
          const theirs = echoed ? withoutEcho(event) : event

          begun = event.type === 'partial' || !event.text
          if (theirs.type === 'final' || theirs.text) listener(theirs)

          return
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
