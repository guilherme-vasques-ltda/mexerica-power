import { resolveModelAlias } from '@/lib/agent/turn-usage-record'

import type { LastTurn } from './contract'
import type { SessionConfigOption } from '@/lib/claude-code-preview/session-config-options'

// Without the picker's trailing tag, such as "[1m]".
function plain(model: string) {
  const tag = model.endsWith(']') ? model.lastIndexOf('[') : -1

  return (tag > 0 ? model.slice(0, tag) : model).toLowerCase()
}

const DATE = /-(\d{8}|\d{4}-\d{2}-\d{2})$/

// Bedrock spells a model its own way, such as `us.anthropic.claude-…-v1:0`.
const BEDROCK =
  /(?:(?:^|[./])(?:anthropic|amazon|meta|mistral|cohere|ai21|deepseek)\.)|(?:-v\d+:\d+$)/

// The model alone: without the provider, `-latest`, the release date and the revision.
function parts(model: string) {
  const full = plain(model)
  const bare = full.slice(full.lastIndexOf('/') + 1).replace(/(\d)\.(?=\d)/g, '$1-')
  const undated = bare.replace(/-latest$/, '')
  const unrevised = undated.replace(/-\d{3}$/, '')

  return {
    full,
    name: unrevised.replace(DATE, ''),
    date: DATE.exec(unrevised)?.[1]?.replaceAll('-', ''),
    revision: undated.slice(unrevised.length),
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

  if (names.some(({ full }) => full === wanted.full)) return 'same'
  if ([wanted, ...names].some(({ full }) => BEDROCK.test(full))) return 'unknown'
  const namesakes = names.filter(({ name }) => name === wanted.name)
  const sameRelease = namesakes.some(
    ({ date, revision }) =>
      revision === wanted.revision && (!date || !wanted.date || date === wanted.date),
  )

  if (sameRelease) return 'same'
  // Another release of it, a name that moves, or still an alias.
  if (namesakes.length || wanted.latest || names.some(({ latest }) => latest)) return 'unknown'

  return /\d/.test(wanted.name) ? 'different' : 'unknown'
}
