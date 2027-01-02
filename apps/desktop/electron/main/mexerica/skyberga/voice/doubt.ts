// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The recognizer may leave a short word out: "no… delete it" arrives as "delete it". The helper tells
// where a short voice was followed by a pause, and a request that began like that is not acted on.
import { parseLocalVoiceControl } from './control.ts'
import { withoutFillers } from './fillers.ts'

/** With one of these written first, nothing was turned around. */
const SAYS_NO = new Set(
  `não nao nunca nem jamais no not never don't dont non ne mai nein nicht nie kein keine nigdy
  не нет ні никогда ніколи`.split(/\s+/),
)

const words = (text: string) => text.trim().split(/\s+/).filter(Boolean).length

/** `alone`: how many words came before each short voice. `asked` is `said` without the name. */
export const beganAlone = (alone: readonly number[], said: string, asked: string) =>
  alone.includes(words(said) - words(asked))

/** Stopping is the safe side, so it is never held back. */
export function actsInDoubt(asked: string) {
  const control = parseLocalVoiceControl(withoutFillers(asked))
  const first = asked.toLowerCase().replaceAll('’', "'").split(/[^\p{L}']+/u)[0] ?? ''

  return SAYS_NO.has(first) || control === 'pause' || control === 'stop' || control === 'cancel'
}
