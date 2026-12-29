// The research tools a Bot gets on its maker's own Exa or Firecrawl key (MEP-1598). They are listed
// only while a service is in use, this Bot was let into it and its key works, and they run only in
// the maker's own turns. The Bot never sees the key nor picks the service.
import { z } from 'zod'

import { isStaleTurnBoundContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { ownerDmTurn } from '@/mexerica/memory-control/owner-dm-turn'
import { MAX_RESULTS } from '@/mexerica/websearch/sanitize'

import { researchAccess, runResearch } from './run'

import type { ResearchCall, ResearchRunDeps } from './run'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolResult } from '@/lib/mcp/protocol'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

export type ResearchModuleDeps = ResearchRunDeps & {
  bot: (sessionId: string, teamId: string) => Promise<StorageBot | null>
  /** Whether a turn woken by a post is the maker's own post in their private chat with the Bot. */
  ownerPost?: (ctx: PreviewToolContext) => Promise<boolean>
}

const searchInput = z
  .object({
    query: z.string().trim().min(1).max(500),
    count: z.number().int().min(1).max(MAX_RESULTS).default(5),
    days: z.number().int().min(1).max(365).optional(),
  })
  .strict()
const readInput = z
  .object({
    url: z.string().trim().url().max(2048),
    continuation: z
      .string()
      .regex(/^[0-9a-f-]{36}:[1-9]$/)
      .optional(),
  })
  .strict()

const PAYS =
  "Each call spends credit on the person's own account, within a limit per turn and per day."

const DEFINITIONS = [
  {
    name: 'research_search',
    description: `Search the web with the research service the person picked; \`days\` keeps only recent results. Returns sources (title, link, date, excerpt): cite the ones you use. Leave private data out of the query. ${PAYS}`,
    inputSchema: toolInputJsonSchema(searchInput),
  },
  {
    name: 'research_read_page',
    description:
      "Read a public page with the person's chosen research service. The first read spends credit. If the result has next, pass that object back to read the next part in the same turn without another request. Say if relevant parts remain unread.",
    inputSchema: toolInputJsonSchema(readInput),
  },
]

const EMPTY: PreviewToolModule = { definitions: [], handlers: () => ({}) }

const OWNER_ONLY =
  'research_owner_only: research runs only in a message its owner sent to this Bot, not for other people or automations'

/** The turn a call belongs to, when it is one the Bot's maker started themself. */
export async function makerTurn(
  ctx: PreviewToolContext,
  bot: StorageBot,
  deps: Pick<ResearchModuleDeps, 'ownerPost'>,
) {
  const turnKey = ctx.callerTurnKey ?? ctx.turnKey

  if (ctx.userId !== bot.userId || (ctx.conversationOwnerUserId ?? ctx.userId) !== bot.userId)
    return null
  if (!turnKey || isStaleTurnBoundContext(ctx, { requireActiveTurn: true })) return null
  const human = ctx.turnOrigin !== 'trigger' && ctx.turnHuman === true

  return human || (await (deps.ownerPost ?? ownerDmTurn)(ctx))
    ? { sessionId: ctx.sessionId, turnKey }
    : null
}

export async function researchToolModuleWith(
  ctx: PreviewToolContext,
  deps: ResearchModuleDeps,
): Promise<PreviewToolModule> {
  if (!deps.settings().enabled) return EMPTY
  const bot = await deps.bot(ctx.sessionId, ctx.teamId)

  if (!bot || ctx.userId !== bot.userId) return EMPTY
  const listed = typeof (await researchAccess(deps, bot)) !== 'string'

  return {
    definitions: listed ? DEFINITIONS : [],
    // Kept while nothing is listed, so a Bot already running reads why its next call was refused.
    handlers: (current) => {
      const run = async (call: ResearchCall): Promise<ToolResult> => {
        const turn = await makerTurn(current, bot, deps)

        if (!turn) return toolError(OWNER_ONLY)
        const outcome = await runResearch(deps, bot, turn, call)

        return outcome.ok
          ? toolResult(outcome.answer)
          : toolError(`${outcome.code}: ${outcome.message}`)
      }

      return {
        research_search: async (args) => {
          const input = searchInput.safeParse(args)

          return input.success
            ? run({ kind: 'search', ...input.data })
            : toolError('research_input_invalid: the query is missing, too long or out of range')
        },
        research_read_page: async (args) => {
          const input = readInput.safeParse(args)

          return input.success
            ? run({ kind: 'read', ...input.data })
            : toolError(
                'research_input_invalid: provide a public address and, when continuing, the returned continuation',
              )
        },
      }
    },
  }
}
