// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a saved request may be called.
import { asksAgain } from '../again.ts'
import { parseInstantCommand } from '../instant.ts'
import { parseLocalVoiceControl } from '../voice/control.ts'

import { fold } from './match.ts'
import { RESERVED_WORDS } from './name-words.ts'
import { asksToOpen, parseSavedPhrase } from './phrases.ts'
import { holdsSecret } from './secrets.ts'

const EDGES = /^[\p{P}\p{S}\s]+|(?<![\p{P}\p{S}\s])[\p{P}\p{S}\s]+$/gu

/** Two names are one when only case, accents, spaces or punctuation around them differ. */
export const nameKey = (name: string) =>
  fold(name.normalize('NFKC')).replace(/\s+/gu, ' ').replace(EDGES, '')

const reserved = new Set(RESERVED_WORDS.map(nameKey))

export function nameProblem(name: string): 'command' | 'secret' | 'invalid' | null {
  if (holdsSecret(name)) return 'secret'
  const key = nameKey(name)
  const short = Array.from(name.trim().replace(EDGES, ''))

  if (
    short.length < (/^\p{Script=Han}/u.test(short.join('')) ? 1 : 2) ||
    short.length > 40 ||
    name.trim().split(/\s+/u).length > 6 ||
    !/[\p{L}\p{N}]/u.test(key)
  )
    return reserved.has(key) ? 'command' : 'invalid'
  const said = name.trim()

  return reserved.has(key) ||
    parseLocalVoiceControl(said) ||
    asksAgain(said) ||
    parseInstantCommand(said) ||
    parseSavedPhrase(said) ||
    asksToOpen(said)
    ? 'command'
    : null
}
