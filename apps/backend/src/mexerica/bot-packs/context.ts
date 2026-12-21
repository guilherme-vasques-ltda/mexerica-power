import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getSkillManifest, teamSkillsScope } from '@/lib/agent/skill-store/service'
import { isSkillsStoreConfigured } from '@/lib/agent/skill-store/sync'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { heldSkillNames } from '@/mexerica/skill-approval/gate'

import { liveSource } from './call-guard'
import { packId, resolvePacks, renderCatalog, shownCatalog } from './model'
import { mongoPackStore } from './store'

import type { PackItem, PackStates } from './model'
import type { PackStore } from './store'

export type PackSource = {
  sessionId: string
  userId: string
  teamId: string
  mcpServerIds: readonly string[]
}

/** Everything the rules read, injectable so the rules are tested without a database. */
export type PackDeps = {
  enabled: () => boolean
  /** The Bot a conversation belongs to: itself, or the Bot above a Task. */
  source: (sessionId: string) => Promise<PackSource | null>
  servers: (teamId: string, ids: readonly string[]) => Promise<{ id: string; name: string }[]>
  skills: (teamId: string) => Promise<{ name: string; description: string | null }[]>
  store: PackStore
  now: () => Date
}

const HEX = /^[a-f0-9]{24}$/iu

export const livePackDeps: PackDeps = {
  enabled: () => config.mexericaBotPacks.enabled,
  source: liveSource,
  async servers(teamId, ids) {
    const found = ids.filter((id) => HEX.test(id)).map((id) => new ObjectId(id))

    if (found.length === 0) return []
    const rows = await teamMcpServers()
      .find({ teamId, _id: { $in: found } })
      .toArray()

    return rows.map((row) => ({ id: row._id.toHexString(), name: row.name }))
  },
  async skills(teamId) {
    if (!isSkillsStoreConfigured()) return []
    const scope = teamSkillsScope(teamId)
    const [manifest, held] = await Promise.all([getSkillManifest(scope), heldSkillNames(scope)])

    return manifest.skills
      .filter((skill) => !held.has(skill.name))
      .map(({ name, description }) => ({ name, description }))
  },
  store: mongoPackStore,
  now: () => new Date(),
}

export type PackContext = {
  bot: { botId: string; teamId: string; ownerId: string }
  items: PackItem[]
  states: PackStates
  /** Read before the states, so a load made under it is void if the states change meanwhile. */
  generation: number
}

/** What the Bot may use now, as packs: its selected servers and its approved team skills. Nothing else. */
export async function readPackContext(
  sessionId: string,
  teamId: string,
  deps: PackDeps,
): Promise<PackContext | null> {
  if (!deps.enabled()) return null
  const source = await deps.source(sessionId)

  if (source?.teamId !== teamId) return null
  const bot = { botId: source.sessionId, teamId, ownerId: source.userId }
  const generation = await deps.store.generation(bot)
  const [servers, skills, states] = await Promise.all([
    deps.servers(teamId, source.mcpServerIds),
    deps.skills(teamId),
    deps.store.states(bot),
  ])
  const items: PackItem[] = [
    ...servers.map(({ id, name }) => ({
      id: packId('mcp', id.toLowerCase()),
      kind: 'mcp' as const,
      name,
      description: 'Tools from a server connected to this Bot.',
    })),
    ...skills.map(({ name, description }) => ({
      id: packId('skill', name),
      kind: 'skill' as const,
      name,
      description: description ?? '',
    })),
  ]

  return { bot, items, states, generation }
}

export type BotPacksTurn = {
  hiddenMcpIds: ReadonlySet<string>
  hiddenSkills: string[]
  catalogBlock: string
  /** The packs the catalog offered this turn: the only ones `use_pack` may load during it. */
  listed: ReadonlySet<string>
}

/**
 * The turn's view of a Bot's packs, or null when nothing differs from today: the feature is off, the
 * conversation is not under a Bot, or every pack is `always`. The first read of a turn is kept for
 * all its later reads, so the prompt, the servers and `use_pack` see one view. Pack loads and drops of the running
 * turn show from the next one, and stale loads (revoked, off, dropped) are pruned here.
 */
export function botPacksForTurn(
  input: { sessionId: string; teamId: string; turn?: string },
  deps: PackDeps = livePackDeps,
): Promise<BotPacksTurn | null> {
  if (!input.turn) return computeTurn(input, deps)
  const frozen = FROZEN.get(deps) ?? new Map<string, Promise<BotPacksTurn | null>>()
  const key = `${input.sessionId}\0${input.teamId}\0${input.turn}`
  const known = frozen.get(key)

  if (known) return known
  const pending = computeTurn(input, deps)

  FROZEN.set(deps, frozen)
  frozen.set(key, pending)
  pending.catch(() => frozen.delete(key))
  if (frozen.size > FROZEN_MAX) frozen.delete(frozen.keys().next().value!)

  return pending
}

const FROZEN = new WeakMap<PackDeps, Map<string, Promise<BotPacksTurn | null>>>()
const FROZEN_MAX = 256

async function computeTurn(
  input: { sessionId: string; teamId: string; turn?: string },
  deps: PackDeps,
): Promise<BotPacksTurn | null> {
  const context = await readPackContext(input.sessionId, input.teamId, deps)

  if (!context || Object.keys(context.states).length === 0) return null
  const { bot, items, states, generation } = context
  const turn = input.turn ?? ''

  if (turn) await deps.store.markTurn(bot, input.sessionId, turn, deps.now())
  const loaded = await deps.store.loaded(bot, input.sessionId, generation)
  const resolved = resolvePacks({ items, states, loaded, turn })

  if (resolved.changed) {
    const kept = new Set(resolved.keep)

    await deps.store.forget(
      bot,
      input.sessionId,
      loaded.filter((entry) => !kept.has(entry)),
    )
  }

  return {
    hiddenMcpIds: new Set(
      resolved.hidden
        .filter((item) => item.kind === 'mcp')
        .map((item) => item.id.slice('mcp:'.length)),
    ),
    hiddenSkills: resolved.hidden.filter((item) => item.kind === 'skill').map((item) => item.name),
    catalogBlock: renderCatalog(resolved.catalog),
    listed: new Set(shownCatalog(resolved.catalog).items.map((item) => item.id)),
  }
}

/** A new choice of states replaces the old one and starts a new generation: an old load never revives with it. */
export const saveBotStates = (
  bot: PackContext['bot'],
  states: PackStates,
  deps: Pick<PackDeps, 'store' | 'now'>,
) => deps.store.saveStates(bot, states, deps.now())
