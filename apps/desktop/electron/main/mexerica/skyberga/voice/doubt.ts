// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The recognizer may leave a short word out: "no… delete it" arrives as "delete it". The helper tells
// where a short voice was followed by a pause, and what else the words were taken for. A request that
// may have lost its "no" is not acted on.
import { parseLocalVoiceControl } from './control.ts'
import { withoutFillers } from './fillers.ts'

/** With one of these written first, nothing was turned around. */
const SAYS_NO = new Set(
  `não nao nunca nem jamais no not never don't dont non ne mai nein nicht nie kein keine nigdy
  не нет ні никогда ніколи`.split(/\s+/),
)

const words = (text: string) => text.trim().split(/\s+/).filter(Boolean).length
/** In Portuguese "no" is "in the". */
const noesOf = (text: string) =>
  text
    .toLowerCase()
    .replaceAll('’', "'")
    .split(/[^\p{L}']+/u)
    .filter((word) => SAYS_NO.has(word) && word !== 'no')

/** `alone`: how many words came before each short voice. `asked` is `said` without the name. */
export const beganAlone = (alone: readonly number[], said: string, asked: string) =>
  alone.includes(words(said) - words(asked))

/** The recognizer also took the words for something with a "no" that is not written. */
export const maybeSaidNo = (others: readonly string[], said: string) => {
  const written = noesOf(said).length

  return others.some((other) => noesOf(other).length > written)
}

/** Stopping is the safe side, so it is never held back. */
export function actsInDoubt(asked: string) {
  const control = parseLocalVoiceControl(withoutFillers(asked))
  const first =
    asked
      .toLowerCase()
      .replaceAll('’', "'")
      .split(/[^\p{L}']+/u)[0] ?? ''

  return SAYS_NO.has(first) || control === 'pause' || control === 'stop' || control === 'cancel'
}
