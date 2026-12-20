// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AGENTS, AGENT_PACKAGES } from './typed-guard-rules.ts'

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

/** In a shell, these expansions can assemble any word, so a typed line holding one is refused outright. */
export function isShellExpansionRisk(
  text: string,
  isDestructive: (value: string) => boolean,
): boolean {
  if (/\$\{|\$\(|\$'|\$"|\$IFS\b/u.test(text)) return true
  if (!text.includes('`')) return false
  const plain = withoutShellExpansions(text.replaceAll('`', ' '))

  return AGENT_WORD.test(plain) || isDestructive(plain)
}
