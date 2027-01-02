// Characters people cannot see, and the licence the package states.
import { warn } from './finding'
import { matcher } from './patterns'

import type { Finding } from './finding'

const FLAG = /\u{1F3F4}[\u{E0020}-\u{E007E}]{1,8}\u{E007F}/gu
// Invisible letters, or a long run of characters with no width, can only carry a message.
const smuggles = matcher(
  /[\u{E0020}-\u{E007E}]{4}/u,
  /(?:\p{Default_Ignorable_Code_Point}(?<![\uFE00-\uFE0F\u00AD])){8}/u,
)
const SPLIT_WORD = /[A-Za-z](?:[\u200B\u200C\u2060-\u2064]|\u200D|\uFEFF)+[A-Za-z]/gu
const REORDERED = /[\u202A-\u202E\u2066-\u2069]/u
const LOOKALIKE =
  /https?:\/\/(?=[^\s/]*[A-Za-z])(?=[^\s/]*[\p{Script=Cyrillic}\p{Script=Greek}])[^\s/]+/u
const SCRIPT = /\.(?:sh|bash|zsh|py|js|mjs|cjs|ts|tsx|jsx|rb|pl|php|ps1|go|rs)$/iu
const LICENCE_FILE = /^(?:LICEN[CS]E|COPYING)(?:[.-][\w.-]+)?$/iu
const restricts = matcher(
  /\bA?GPL-\d|GNU (?:AFFERO )?GENERAL PUBLIC LICENSE|Server Side Public License|\bSSPL\b/iu,
  /PolyForm|Business Source License|Commons Clause/iu,
  /Non-?Commercial|\bCC-BY(?:-NC|-ND)|NoDerivatives/iu,
  /^license:\s*["']?proprietary/imu,
)
const RESERVED = /all rights reserved/iu
const FORBIDS =
  /\b(?:may not|must not|prohibited|without (?:the |prior |express |written )*permission)\b/iu

export function inspectCharacters(path: string, text: string): Finding[] {
  const plain = text.replace(FLAG, '')
  const found: Finding[] = []

  if (smuggles(plain)) return [{ level: 'block', reason: 'hidden_instruction' }]
  if ([...plain.matchAll(SPLIT_WORD)].length >= 3)
    found.push(warn('invisible_characters', 'Has words split by characters that cannot be seen.'))
  if (SCRIPT.test(path) && REORDERED.test(plain))
    found.push(warn('invisible_characters', 'Has code shown in a different order than it runs.'))
  if (LOOKALIKE.test(plain))
    found.push(warn('lookalike_link', 'Has a link that imitates the address of another site.'))

  return found
}

/** Reads only what states a licence: its file, the header of SKILL.md and an SPDX line. */
export function inspectLicence(path: string, text: string): Finding[] {
  const stated = LICENCE_FILE.test(path)
    ? text.slice(0, 4000)
    : [
        path === 'SKILL.md' ? /^---\r?\n[\s\S]{0,8000}?^license:[^\n]*/mu.exec(text)?.[0] : '',
        /SPDX-License-Identifier:[^\n]*/u.exec(text.slice(0, 2000))?.[0],
      ]
        .map((part) => part?.split('\n').at(-1) ?? '')
        .join('\n')

  return restricts(stated) || (RESERVED.test(stated) && FORBIDS.test(stated))
    ? [warn('restricted_licence', 'The licence limits how this skill can be used or shared.')]
    : []
}
