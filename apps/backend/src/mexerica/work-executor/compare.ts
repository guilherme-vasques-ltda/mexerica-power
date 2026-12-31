import { resolveModelAlias } from '@/lib/agent/turn-usage-record'

import type { LastTurn } from './contract'
import type { SessionConfigOption } from '@/lib/claude-code-preview/session-config-options'

// Without the picker's trailing tag, such as "[1m]".
function plain(model: string) {
  const tag = model.endsWith(']') ? model.lastIndexOf('[') : -1

  return (tag > 0 ? model.slice(0, tag) : model).toLowerCase()
}

const DATE = /-(\d{8}|\d{4}-\d{2}-\d{2})$/

// The model alone: without the provider, `-latest` and the release date.
function parts(model: string) {
  const full = plain(model)
  const bare = full.slice(full.lastIndexOf('/') + 1)
  const undated = bare.replace(/-latest$/, '')

  return {
    name: undated.replace(DATE, ''),
    date: DATE.exec(undated)?.[1]?.replaceAll('-', ''),
    latest: undated !== bare,
  }
}

/** `unknown` when the two names cannot be told apart for sure, never a guess of a difference. */
export function compareModels(
  asked: string,
  reported: string[],
  sessionConfig?: SessionConfigOption[],
): NonNullable<LastTurn['comparison']> {
  const resolved = resolveModelAlias(asked, sessionConfig)

  if (resolved === 'unknown') return 'unknown'
  const wanted = parts(resolved)
  const names = reported.map(parts)
  const namesakes = names.filter(({ name }) => name === wanted.name)

  if (namesakes.some(({ date }) => !date || !wanted.date || date === wanted.date)) return 'same'
  // Another release of it, a name that moves, or still an alias.
  if (namesakes.length || wanted.latest || names.some(({ latest }) => latest)) return 'unknown'

  return /\d/.test(wanted.name) ? 'different' : 'unknown'
}
