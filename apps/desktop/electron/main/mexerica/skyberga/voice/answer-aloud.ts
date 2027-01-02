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
  speech: Pick<Speech, 'say' | 'more' | 'saying' | 'talkedOver' | 'stop' | 'onEvent'>
  locale: () => string
  /** The answer is over, and nothing more will be said. */
  answered: () => void
}) {
  const { speech, locale } = options
  /** Which answer this is. One the person stopped never says it is over. */
  let current = ''
  let text = ''
  /** How much of `text` already went to the voice. */
  let told = 0
  let speechId: string | null = null
  /** The person, or another speech, cut it: the rest is only written. */
  let cut = false
  /** What makes it the person's turn: what is written meanwhile, and after it in that answer, is not said. */
  const theirs = new Set<'button' | 'talking'>()
  let over = true

  speech.onEvent((event) => {
    if (event.speechId !== speechId) return
    if (event.event === 'cancelled') cut = true
    if (speech.saying() === null) speechId = null
  })

  function tell(until: number) {
    const parts = partsOf(text.slice(told, until), locale())

    told = until
    if (theirs.size) cut = true
    if (cut || !parts.length) return
    if (speechId && speech.more(speechId, parts)) return
    speechId = speech.say(parts, locale())
    if (!speechId) cut = true
  }

  return {
    /** Nothing is left to write. Between two stretches of an answer the voice may be silent. */
    over: () => over,
    theirs: () => theirs.size > 0,
    /**
     * Skyberga began to act: it is quiet, so a "stop" from the person is heard. What comes after
     * the step is said.
     */
    hush() {
      if (!speechId) return
      speech.stop()
      cut = false
      told = text.length
    },
    /** The person's turn to talk: with the button held, or once they called it by its name. */
    turn(by: 'button' | 'talking', on: boolean) {
      if (on === theirs.has(by)) return
      if (on) {
        theirs.add(by)
        speech.stop()
      } else theirs.delete(by)
    },
    /** The answer so far. What does not go on from the last text is a new stretch of it. */
    hear(id: string, next: string, done: boolean) {
      if (id !== current) {
        current = id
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
      if (done && speech.saying() === null && !speech.talkedOver()) options.answered()
    },
  }
}
