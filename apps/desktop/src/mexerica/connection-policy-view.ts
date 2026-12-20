import { GOOGLE_SLUGS } from './composio/catalog-dedupe.ts'

import type {
  ConnectionEffect,
  ConnectionPolicyEntry,
  ConnectionPolicyWrite,
} from './connection-policy-contract'

/** The buttons a connection offers; `read` and `custom` are the server's selected-actions mode. */
export type PolicyLevel = 'none' | 'read' | 'custom' | 'all'
export type PolicyFilter = 'all' | 'unset' | 'set'

export type ServiceGroup = {
  key: string
  source: ConnectionPolicyEntry['source']
  service: string
  /** The slug `ConnectionLogo` draws: a personal Google account uses its catalog slug. */
  logoSlug: string
  entries: ConnectionPolicyEntry[]
}

/** The levels a connection can take: one that does not tell its actions apart is all or nothing. */
export function levelsOf(entry: ConnectionPolicyEntry): PolicyLevel[] {
  const effects = entry.applicableEffects

  if (!effects.length) return ['none', 'all']

  return effects.includes('read') ? ['none', 'read', 'custom', 'all'] : ['none', 'custom', 'all']
}

/** The button that shows a connection's choice; null while nothing was chosen. */
export function levelOf(entry: ConnectionPolicyEntry): PolicyLevel | null {
  const { mode, effects } = entry.policy

  if (mode === 'unset') return null
  if (mode !== 'selected') return mode

  return effects.length === 1 && effects[0] === 'read' ? 'read' : 'custom'
}

/** The buttons a whole service offers: every level one of its connections can take. */
export function groupLevels(entries: ConnectionPolicyEntry[]): PolicyLevel[] {
  const offered = new Set(entries.flatMap(levelsOf))

  return (['none', 'read', 'custom', 'all'] as const).filter((level) => offered.has(level))
}

/** The level every connection shares; null when they differ or one has no choice yet. */
export function sharedLevel(entries: ConnectionPolicyEntry[]): PolicyLevel | null {
  const levels = new Set(entries.map(levelOf))

  return levels.size === 1 ? [...levels][0] : null
}

/**
 * The write that puts a connection at a level, or null when the level does not fit it. Custom keeps
 * the actions already chosen unless `effects` names others; the all-actions write carries its
 * confirmation, so callers send it only after the owner confirmed.
 */
export function writeFor(
  entry: ConnectionPolicyEntry,
  level: PolicyLevel,
  effects?: ConnectionEffect[],
): ConnectionPolicyWrite | null {
  const { revision } = entry.policy

  if (level === 'none') return { mode: 'none', revision }
  if (level === 'all') return { mode: 'all', confirmAllActions: true, revision }
  if (!levelsOf(entry).includes(level)) return null
  const kept = entry.policy.mode === 'selected' ? entry.policy.effects : []
  const wanted = level === 'read' ? ['read'] : (effects ?? kept)

  return {
    mode: 'selected',
    effects: entry.applicableEffects.filter((effect) => wanted.includes(effect)),
    revision,
  }
}

const logoSlugOf = (entry: ConnectionPolicyEntry) =>
  entry.source === 'personal' && Object.hasOwn(GOOGLE_SLUGS, entry.service)
    ? GOOGLE_SLUGS[entry.service as keyof typeof GOOGLE_SLUGS]
    : entry.service

/** Connections by service and origin, the largest service first. */
export function groupByService(entries: ConnectionPolicyEntry[]): ServiceGroup[] {
  const groups = new Map<string, ServiceGroup>()

  for (const entry of entries) {
    const service = entry.source === 'mcp' ? 'mcp' : entry.service
    const key = `${entry.source}:${service}`
    const group = groups.get(key)

    if (group) group.entries.push(entry)
    else {
      groups.set(key, {
        key,
        source: entry.source,
        service,
        logoSlug: logoSlugOf(entry),
        entries: [entry],
      })
    }
  }

  return [...groups.values()].sort(
    (a, b) => b.entries.length - a.entries.length || a.key.localeCompare(b.key),
  )
}

const squash = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9]/g, '')

/** Whether a connection answers a search over its service, name and account. */
export function matchesQuery(
  entry: ConnectionPolicyEntry,
  serviceName: string,
  query: string,
): boolean {
  const needle = query.trim().toLowerCase()

  if (!needle) return true
  const text = [serviceName, entry.service, entry.name, entry.account ?? ''].join(' ').toLowerCase()

  return text.includes(needle) || (squash(needle) !== '' && squash(text).includes(squash(needle)))
}

export function matchesFilter(entry: ConnectionPolicyEntry, filter: PolicyFilter): boolean {
  if (filter === 'all') return true

  return (entry.policy.mode === 'unset') === (filter === 'unset')
}

/** A connection's name, and its account only where it says something the name does not. */
export function accountLabel(entry: ConnectionPolicyEntry): {
  name: string
  account: string | null
} {
  const account = entry.account?.trim()

  return { name: entry.name, account: account && account !== entry.name ? account : null }
}
