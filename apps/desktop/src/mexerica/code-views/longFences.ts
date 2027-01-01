import { createContext, useContext } from 'react'

import { PREFIX } from '../code-detect/languages'

import { COLORED_CHARS } from './limits'
import { VIEW_LANGUAGES } from './views'

type Bodies = ReadonlyMap<string, string>

const OPENING = /^( {0,3})(`{3,}|~{3,})([\w-]*)/gm
const NAME = `long-code-${Math.random().toString(36).slice(2)}-`
const NONE: Bodies = new Map()

/** The long blocks of the message being drawn, by the name each has in its Markdown. */
export const LongFencesContext = createContext<Bodies>(NONE)

/** Markdown reads a message line by line, so a very long block goes around it under a short name. */
export function liftLongFences(markdown: string): { markdown: string; bodies: Bodies } {
  if (markdown.length < COLORED_CHARS) return { markdown, bodies: NONE }
  const bodies = new Map<string, string>()
  let out = ''
  let at = 0

  OPENING.lastIndex = 0
  for (let match = OPENING.exec(markdown); match; match = OPENING.exec(markdown)) {
    const [, indent, fence = '', language = ''] = match
    const start = markdown.indexOf('\n', match.index) + 1
    const closing = new RegExp(`\\n {0,3}${fence}[\`~]*[ \\t\\r]*(?=\\n|$)`, 'g')

    closing.lastIndex = start - 1
    const end = start > 0 ? closing.exec(markdown) : null

    if (!end) break
    const body = markdown.slice(start, end.index)
    const drawn = language.startsWith(PREFIX) || VIEW_LANGUAGES.includes(language)

    if (body.length > COLORED_CHARS && drawn && !indent) {
      const name = NAME + String(bodies.size)

      bodies.set(name, body)
      out += markdown.slice(at, start) + name
      at = end.index
    }
    OPENING.lastIndex = closing.lastIndex
  }

  return bodies.size > 0
    ? { markdown: out + markdown.slice(at), bodies }
    : { markdown, bodies: NONE }
}

/** The code of a block, whether Markdown read it or it went around. */
export function useFenceCode(code: string): string {
  return useContext(LongFencesContext).get(code.trimEnd()) ?? code
}
