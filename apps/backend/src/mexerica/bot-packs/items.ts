import { promises as fs } from 'node:fs'

import { config } from '@/config'
import { getBuiltinSkillsDirectory } from '@/lib/agent/skill-store/inject'
import { syncSharedSkills } from '@/lib/agent/skill-store/merge'
import { parseSkillDescription, teamSkillsScope } from '@/lib/agent/skill-store/service/shared'

import { createCatalogActions } from '../composio-actions'
import { namedViews } from '../composio-connection-views'
import { officialConversationAccounts } from '../official-mcp/conversation-accounts'
import { approvedScopePackages } from '../skill-validation/delivery'

import { isPackId, packId } from './model'

import type { PackSource } from './context'
import type { PackItem, PackKind } from './model'

let actions: ReturnType<typeof createCatalogActions> | undefined

/**
 * The Mexerica Plugins connections the Bot may use. One moved from an older record is left out: the
 * older path still reaches the same account, so a choice here would not hold.
 */
async function pluginItems({ sessionId, teamId, userId, topic }: PackSource): Promise<PackItem[]> {
  const { byos } = config

  if (topic || !byos.mexericaComposioCatalog || !byos.composio.apiKey?.trim()) return []
  actions ??= createCatalogActions()
  const granted = await actions.granted({ teamId, ownerUserId: userId, botId: sessionId })
  const rows = granted.filter((row) => row.migratedFrom === undefined)

  return (await namedViews(userId, rows, byos.mexericaConnectionNames)).map((view) => ({
    id: packId('plugin', view.id),
    kind: 'plugin' as const,
    name: `${view.toolkit}-${view.id.slice(-6)}`,
    title: view.displayName,
    description: `A ${view.toolkit} connection of this Bot, id ${view.id}.`,
  }))
}

async function connectorItems({ sessionId, teamId, userId }: PackSource): Promise<PackItem[]> {
  const accounts = await officialConversationAccounts({ teamId, userId, conversationId: sessionId })

  return accounts.map(({ id, server, provider, label }) => ({
    id: packId('connector', id),
    kind: 'connector' as const,
    name: server,
    title: label,
    description: `Tools from ${provider}, connected to this Bot.`,
  }))
}

/** The team's own skills, as they are delivered; a built-in one of the same name wins, so it is not here. */
async function skillItems({ teamId }: PackSource): Promise<PackItem[]> {
  const stale = await syncSharedSkills(teamId)
  const [packages, builtin] = await Promise.all([
    approvedScopePackages(teamSkillsScope(teamId), stale),
    fs.readdir(getBuiltinSkillsDirectory()),
  ])
  const taken = new Set(builtin)

  return [...packages]
    .filter(([name]) => !taken.has(name) && isPackId(packId('skill', name)))
    .map(([name, files]) => ({
      id: packId('skill', name),
      kind: 'skill' as const,
      name,
      description:
        parseSkillDescription(files.get('SKILL.md')?.toString('utf8') ?? '') ?? 'A team skill.',
    }))
}

const READERS: [PackKind, (source: PackSource) => Promise<PackItem[]>][] = [
  ['plugin', pluginItems],
  ['connector', connectorItems],
  ['skill', skillItems],
]

export async function livePackItems(
  source: PackSource,
  kinds: ReadonlySet<PackKind>,
): Promise<PackItem[]> {
  const read = READERS.filter(([kind]) => kinds.has(kind)).map(([, items]) => items(source))

  return (await Promise.all(read)).flat()
}
