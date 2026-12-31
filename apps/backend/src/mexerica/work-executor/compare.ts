import { resolveModelAlias } from '@/lib/agent/turn-usage-record'

import type { LastTurn } from './contract'
import type { SessionConfigOption } from '@/lib/claude-code-preview/session-config-options'

// Without the picker's trailing tag, such as "[1m]".
function plain(model: string) {
  const tag = model.endsWith(']') ? model.lastIndexOf('[') : -1

  return (tag > 0 ? model.slice(0, tag) : model).toLowerCase()
}

/** `unknown` when the two names cannot be told apart for sure, never a guess of a difference. */
export function compareModels(
  asked: string,
  reported: string[],
  sessionConfig?: SessionConfigOption[],
): NonNullable<LastTurn['comparison']> {
  const resolved = resolveModelAlias(asked, sessionConfig)

  if (resolved === 'unknown') return 'unknown'
  const wanted = plain(resolved)
  const names = reported.map(plain)
  const dated = (name: string) => name.replace(/-\d{8}$/, '')

  if (names.some((name) => name === wanted || dated(name) === wanted)) return 'same'
  // Still an alias, or one name carries a provider the other leaves out.
  if (!/[\d/]/.test(wanted)) return 'unknown'
  if (names.some((name) => name.endsWith(`/${wanted}`) || wanted.endsWith(`/${name}`)))
    return 'unknown'

  return 'different'
}
