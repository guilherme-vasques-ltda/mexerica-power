// `use_pack` and `drop_pack` (MEP-1574): the model loads or unloads, for this session only, a
// server, connection or team skill its owner put in the Bot's catalog. They never add access: the
// choices come from what the Bot already may use, an `off` pack cannot be named, and approval and
// permission rules stay where they were. A load or a drop shows from the next turn.
import { z } from 'zod'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { botPacksForTurn, livePackDeps, namedTo, readPackContext } from './context'
import { matchPack, stateOf } from './model'

import type { PackDeps } from './context'
import type { PackItem } from './model'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

const input = z.object({ name: z.string().trim().min(1).max(200) }).strict()
const NEXT_TURN = 'It shows from your next message; nothing changes for the rest of this turn.'
const CHANGED =
  'pack_changed: the packs of this chat changed or are full, so nothing was loaded. Try again from your next message.'
const DROPPED = 'It stops working now and leaves your instructions from your next message.'
const SKILL_DROPPED = 'It leaves your skills from your next message.'

const USE = {
  name: 'use_pack',
  description:
    'Load a pack from the pack catalog in your instructions, so it is available from your next message in this chat. Only packs listed there can be loaded; it grants no new access and approval rules stay the same.',
  inputSchema: toolInputJsonSchema(input),
}
const DROP = {
  name: 'drop_pack',
  description:
    'Unload a pack you loaded with use_pack. Its tools stop working at once, a skill leaves from your next message, and you can load it again later.',
  inputSchema: toolInputJsonSchema(input),
}

const EMPTY: PreviewToolModule = { definitions: [], handlers: () => ({}) }

const isGuest = (ctx: PreviewToolContext) =>
  ctx.conversationOwnerUserId !== undefined && ctx.conversationOwnerUserId !== ctx.userId

const turnOf = (ctx: PreviewToolContext) => ctx.callerTurnKey ?? ctx.turnKey ?? ''

async function handle(
  ctx: PreviewToolContext,
  args: Record<string, unknown>,
  deps: PackDeps,
  action: 'use' | 'drop',
) {
  const parsed = input.safeParse(args)

  if (!parsed.success) return toolError('pack_name_required: pass the pack name from the catalog')
  const context = await readPackContext(ctx.sessionId, ctx.teamId, deps, 'chosen')

  if (!context) return toolError('pack_not_found: there is no pack catalog here')
  const { bot, items, states, generation } = context
  const guest = isGuest(ctx)
  const offered = namedTo(items, guest).filter((item) => stateOf(states, item.id) !== 'off')
  const { pack: match, ambiguous } = matchPack(offered, parsed.data.name)

  if (ambiguous) return toolError('pack_ambiguous: use the kind:name form shown in the catalog')
  if (!match) return toolError('pack_not_found: this pack is not in the catalog')
  const turn = turnOf(ctx)

  const session = await deps.store.session(bot, ctx.sessionId, generation)
  const entry = session.packs.find((candidate) => candidate.id === match.id)
  const loaded = entry !== undefined && entry.dropped === undefined

  if (action === 'drop') {
    // Recorded even when nothing is loaded yet, so a load still on its way does not land after it.
    await deps.store.drop(bot, ctx.sessionId, generation, match.id, deps.now())
    if (!loaded) return toolError('pack_not_loaded: this pack is not loaded')

    return toolResult({
      ok: true,
      pack: match.name,
      note: match.kind === 'skill' ? SKILL_DROPPED : DROPPED,
    })
  }
  if (stateOf(states, match.id) === 'always')
    return toolResult({ ok: true, pack: match.name, note: 'It is already available.' })
  if (loaded) return toolResult({ ok: true, pack: match.name, note: 'It is already loaded.' })
  const order = session.order(turn)

  if (order === 0) return toolError(CHANGED)
  const frozen = await botPacksForTurn(
    { sessionId: ctx.sessionId, teamId: ctx.teamId, turn, guest },
    deps,
  )

  // A pack dropped in this very turn is still in its offer, so the frozen catalog does not list it.
  if (!frozen?.listed.has(match.id) && entry?.dropped !== order)
    return toolError('pack_not_found: this pack is not in the catalog')
  // An older turn still running does not undo what a newer one dropped.
  if (entry?.dropped !== undefined && entry.dropped > order) return toolError(CHANGED)
  const written = await deps.store.load(
    bot,
    ctx.sessionId,
    generation,
    { id: match.id, rev: entry?.rev ?? 0 },
    deps.now(),
  )

  if (!written) return toolError(CHANGED)

  return toolResult({ ok: true, pack: match.name, note: NEXT_TURN })
}

/** The two tools, only where the Bot has a catalog; nothing otherwise, so no tool bytes without one. */
export async function botPacksToolModule(
  ctx: PreviewToolContext,
  deps: PackDeps = livePackDeps,
): Promise<PreviewToolModule> {
  const context = await readPackContext(ctx.sessionId, ctx.teamId, deps, 'chosen')

  if (!context) return EMPTY
  const listed = namedTo(context.items, isGuest(ctx)).filter(
    (item: PackItem) => stateOf(context.states, item.id) === 'catalog',
  )

  if (listed.length === 0) return EMPTY

  return {
    definitions: [USE, DROP],
    handlers: (current) => ({
      use_pack: (args) => handle(current, args, deps, 'use'),
      drop_pack: (args) => handle(current, args, deps, 'drop'),
    }),
  }
}
