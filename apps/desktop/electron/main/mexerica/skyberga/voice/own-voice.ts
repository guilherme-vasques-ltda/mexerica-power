// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Keeps Skyberga from hearing itself. While its voice is out, what the microphone writes is thrown
// away, except a word that tells it to stop and that it is not saying itself.
import type { AsrEngine } from './asr.ts'
import type { Speech } from './speech.ts'

/** The sound of the last word is still in the room, and in the recognizer, for this long. */
const TAIL_MS = 300

const HUSH = new Set([
  'para',
  'parar',
  'pare',
  'chega',
  'obrigado',
  'obrigada',
  'silencio',
  'stop',
  'enough',
  'thanks',
])

const wordsOf = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []

export function withoutOwnVoice(
  asr: AsrEngine,
  speech: Pick<Speech, 'saying' | 'stop' | 'onEvent'>,
  tailMs = TAIL_MS,
): AsrEngine & { dispose: () => void } {
  let deaf = false
  let saying = new Set<string>()
  let tail: ReturnType<typeof setTimeout> | undefined

  const follow = () => {
    const text = speech.saying()

    clearTimeout(tail)
    if (text !== null) {
      deaf = true
      saying = new Set(wordsOf(text))
    } else if (deaf)
      tail = setTimeout(() => {
        deaf = false
        // What it wrote of its own voice never becomes the start of what the person says next.
        asr.forget?.()
      }, tailMs)
  }
  const off = speech.onEvent(follow)

  return {
    ...asr,
    onEvent: (listener) =>
      asr.onEvent((event) => {
        if (!deaf || (event.type !== 'partial' && event.type !== 'final')) return listener(event)
        const last = wordsOf(event.text).at(-1)

        if (last && HUSH.has(last) && !saying.has(last)) speech.stop()
      }),
    dispose() {
      clearTimeout(tail)
      off()
    },
  }
}
