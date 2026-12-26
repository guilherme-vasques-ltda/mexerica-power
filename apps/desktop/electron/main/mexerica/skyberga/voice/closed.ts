// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { asksAgain } from '../again.ts'
import { clicksHere } from '../click-here.ts'
import { parseInstantCommand } from '../instant.ts'
import { paceOf } from '../scroll-words.ts'

import type { InstantIntent } from '../instant.ts'

const CLOSED = new Set<InstantIntent['kind']>([
  'clear',
  'control',
  'history',
  'scroll',
  'tab',
  'volume',
  'zoom',
])

/** Whether the words are a whole command already. A name or an address may still be going on. */
export function isClosedCommand(text: string): boolean {
  const intent = parseInstantCommand(text)

  return (
    asksAgain(text) ||
    paceOf(text) !== null ||
    clicksHere(text) !== null ||
    (intent !== null && CLOSED.has(intent.kind))
  )
}
