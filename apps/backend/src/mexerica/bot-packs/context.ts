import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { teamMcpServers } from '@/lib/mcp/team-servers'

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
  source: (sessionId: string) => Promise<PackSource | null | undefined>
  servers: (teamId: string, ids: readonly string[]) => Promise<{ id: string; name: string }[]>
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

/** What the Bot may use now, as packs: its selected connected servers. Nothing else. */
export async function readPackContext(
  sessionId: string,
  teamId: string,
  deps: PackDeps,
): Promise<PackContext | null> {
  if (!deps.enabled()) return null
  const source = await deps.source(sessionId)

  if (source?.teamId !== teamId) return null
  const bot = { botId: source.sessionId, teamId, ownerId: source.userId }
  const [servers, { states, generation }] = await Promise.all([
    deps.servers(teamId, source.mcpServerIds),
    deps.store.bot(bot),
  ])
  const items: PackItem[] = servers.map(({ id, name }) => ({
    id: packId('mcp', id.toLowerCase()),
    kind: 'mcp' as const,
    name,
    description: 'Tools from a server connected to this Bot.',
  }))

  return { bot, items, states, generation }
}

type TurnInput = { sessionId: string; teamId: string; turn?: string; begin?: boolean }

export type BotPacksTurn = {
  hiddenMcpIds: ReadonlySet<string>
  catalogBlock: string
  /** The packs the catalog offered this turn: the only ones `use_pack` may load during it. */
  listed: ReadonlySet<string>
}

/**
 * The turn's view of a Bot's packs, or null when nothing differs from today: the feature is off, the
 * conversation is not under a Bot, or every pack is `always`. The first read of a turn is kept for
 * all its later reads, so the prompt, the servers and `use_pack` see one view. Pack loads and drops of the running
 * turn show from the next one. `begin` marks the assembly of the turn, the only place that gives it
 * its order; any other reader of a turn the server never began gets no load.
 */
export function botPacksForTurn(
  input: TurnInput,
  deps: PackDeps = livePackDeps,
): Promise<BotPacksTurn | null> {
  if (!input.turn) return computeTurn(input, deps)
  const frozen = FROZEN.get(deps) ?? new Map<string, FrozenView>()
  const key = `${input.sessionId}\0${input.teamId}\0${input.turn}`
  const known = frozen.get(key)

  // A read that came before the assembly saw a turn with no order: the assembly replaces it.
  if (known && (known.begun || !input.begin)) return known.view
  const entry = { begun: input.begin === true, view: computeTurn(input, deps) }

  FROZEN.set(deps, frozen)
  frozen.set(key, entry)
  entry.view.catch(() => {
    if (frozen.get(key) === entry) frozen.delete(key)
  })
  if (frozen.size > FROZEN_MAX) frozen.delete(frozen.keys().next().value!)

  return entry.view
}

type FrozenView = { begun: boolean; view: Promise<BotPacksTurn | null> }

const FROZEN = new WeakMap<PackDeps, Map<string, FrozenView>>()
const FROZEN_MAX = 256

async function computeTurn(input: TurnInput, deps: PackDeps): Promise<BotPacksTurn | null> {
  const context = await readPackContext(input.sessionId, input.teamId, deps)

  if (!context || Object.keys(context.states).length === 0) return null
  const { bot, items, states, generation } = context
  const session =
    input.begin && input.turn
      ? await deps.store.beginTurn(bot, input.sessionId, generation, {
          turn: input.turn,
          known: items.map((item) => item.id),
          now: deps.now(),
        })
      : await deps.store.session(bot, input.sessionId, generation)
  const resolved = resolvePacks({
    items,
    states,
    loaded: session.packs,
    order: session.order(input.turn),
    at: 'offer',
  })

  return {
    hiddenMcpIds: new Set(resolved.hidden.map((item) => item.id.slice('mcp:'.length))),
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
