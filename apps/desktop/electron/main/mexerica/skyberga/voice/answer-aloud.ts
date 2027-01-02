// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Says an answer while it is still being written: each sentence goes to the voice as soon as it is
// whole, and only the new text is read each time.
import { partsOf } from './speech.ts'

import type { Speech } from './speech.ts'

/** The end of a sentence or of a line, with what closes it and the space after. */
const WHOLE = /[.!?…]["”»)*_]*\s|[。！？]|\n/gu

/** Where the last whole sentence of `text` ends, or 0. What is inside a block of code never ends one. */
function wholeUntil(text: string) {
  const prose = text.replace(/```[^]*?(?:```|$)/g, (code) => 'x'.repeat(code.length))
  let end = 0

  for (const { index, 0: mark } of prose.matchAll(WHOLE)) end = index + mark.length

  return end
}

export function createAnswerAloud(options: {
  speech: Pick<Speech, 'say' | 'more' | 'saying' | 'onEvent'>
  locale: () => string
  /** The answer is over, and nothing more will be said. */
  answered: () => void
}) {
  const { speech, locale } = options
  let text = ''
  /** How much of `text` already went to the voice. */
  let told = 0
  let speechId: string | null = null
  /** The person, or another speech, cut it: the rest is only written. */
  let cut = false
  let over = true

  const offEvents = speech.onEvent((event) => {
    if (event.event === 'cancelled' && event.speechId === speechId) cut = true
  })

  function tell(until: number) {
    const parts = partsOf(text.slice(told, until), locale())

    told = until
    if (cut || !parts.length) return
    if (speechId && speech.more(speechId, parts)) return
    speechId = speech.say(parts, locale())
  }

  return {
    /** Nothing is left to write. Between two stretches of an answer the voice may be silent. */
    over: () => over,
    /** The answer so far. What does not go on from the last text is a new stretch of it. */
    hear(next: string, done: boolean) {
      if (over) {
        text = ''
        told = 0
        speechId = null
        cut = false
      } else if (!next.startsWith(text)) {
        tell(text.length)
        told = 0
      }
      text = next
      over = done
      const until = done ? text.length : told + wholeUntil(text.slice(told))

      if (until > told) tell(until)
      if (done && speech.saying() === null) options.answered()
    },
    dispose: offEvents,
  }
}
