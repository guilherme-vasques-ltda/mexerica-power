// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AGENTS, AGENT_PACKAGES, BYPASS_FLAGS } from './typed-guard-rules.ts'

export const BYPASS_ANYWHERE = BYPASS_FLAGS.map(
  (rx) => new RegExp(rx.source.replace(/^\^/u, '').replace(/\$$/u, ''), rx.flags),
)

/** Drops shell expansions and quoting, so `cl${X}aude` or `$'rm' -rf /` read as the shell would run them. */
export function withoutShellExpansions(text: string): string {
  return text
    .replace(/\$\{[^}]*\}/gu, '')
    .replace(/\$(?:[A-Za-z_]\w*|[@*#?$!0-9-])/gu, '')
    .replace(/\$(?=['"])/gu, '')
    .replace(/["'\\]/gu, '')
}

const AGENT_WORD = new RegExp(
  `(?:^|[^\\w@/-])(?:${[...AGENTS, ...AGENT_PACKAGES].map((name) => name.replace(/[.*+?^${}()|[\]\\/]/gu, '\\$&')).join('|')})(?![\\w-])`,
  'iu',
)

function isBraceList(word: string): boolean {
  return word.includes('{') && word.includes('}') && /,|\.\./u.test(word)
}

/**
 * In a window that may hold a shell, any expansion can assemble a word, and aliases, globs or
 * pipes can hide the program, so the line is refused on any expansion and checked unquoted.
 */
export function isShellExpansionRisk(
  text: string,
  isDestructive: (value: string) => boolean,
): boolean {
  const joined = text.replace(/\\\r?\n/gu, '')

  if (/\$\S/u.test(joined)) return true
  const masked = joined.replace(/\\[\s\S]|'[^']*'|"[^"]*"/gu, '_')

  if (masked.split(/\s+/u).some(isBraceList)) return true
  const plain = joined.replace(/[`"'\\]/gu, '')

  if (BYPASS_ANYWHERE.some((rx) => rx.test(plain)) || isDestructive(plain)) return true

  return joined.includes('`') && AGENT_WORD.test(plain)
}
