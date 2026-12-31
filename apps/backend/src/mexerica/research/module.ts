// The research tools a Bot gets on its maker's own Exa or Firecrawl key (MEP-1598). They are listed
// only while a service is in use, this Bot was let into it and its key works, and they run only in
// the maker's own turns. The Bot never sees the key nor picks the service.
import { z } from 'zod'

import { isStaleTurnBoundContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { ownerDmTurn } from '@/mexerica/memory-control/owner-dm-turn'
import { MAX_RESULTS } from '@/mexerica/websearch/sanitize'

import { readManagedSource, refreshSource, sourceAnswer } from './sources/refresh'

import { researchAccess, runResearch } from './run'

import type { ManagedSourceDeps } from './sources/refresh'
import type { ResearchCall, ResearchRunDeps } from './run'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolResult } from '@/lib/mcp/protocol'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

export type ResearchModuleDeps = ResearchRunDeps & {
  sources?: ManagedSourceDeps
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
    url: z.string().trim().url().max(2048).optional(),
    requireCurrent: z.boolean().optional(),
    continuation: z
      .string()
      .regex(/^[0-9a-f-]{36}:[1-9]$/)
      .optional(),
  })
  .strict()

const PAYS =
  "Each call spends credit on the person's own account, within a limit per turn and per day."

export const RESEARCH_TOOLS = [
  {
    name: 'research_search',
    description: `Search the web with the research service the person picked; \`days\` keeps only recent results. Returns sources (title, link, date, excerpt): cite the ones you use. Leave private data out of the query. ${PAYS}`,
    inputSchema: toolInputJsonSchema(searchInput),
  },
  {
    name: 'research_read_page',
    description:
      'Omit url to read the monitored source. Cite its recorded date and set requireCurrent for time-sensitive decisions. Other public pages use the chosen research service. The first read spends credit. If the result has next, pass that object back in the same turn without another request. Say if relevant parts remain unread.',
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
  const owner = { teamId: bot.teamId, userId: bot.userId, botId: bot.sessionId }
  const managed = deps.sources ? await readManagedSource(deps.sources, owner) : null

  return {
    definitions: listed ? RESEARCH_TOOLS : managed ? [RESEARCH_TOOLS[1]] : [],
    // Kept while nothing is listed, so a Bot already running reads why its next call was refused.
    handlers: (current) => {
      const sameConversation = current.teamId === bot.teamId && current.sessionId === ctx.sessionId
      const run = async (call: ResearchCall): Promise<ToolResult> => {
        const turn = sameConversation && (await makerTurn(current, bot, deps))

        if (!turn) return toolError(OWNER_ONLY)
        const outcome = await runResearch(deps, bot, turn, call)

        if (!outcome.ok) return toolError(`${outcome.code}: ${outcome.message}`)
        // For the server's own use: what the Bot reads already says the limit in `note`.
        const { pdfLimit: _, ...answer } = outcome.answer

        return toolResult(answer)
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

          if (!input.success || (input.data.continuation && !input.data.url))
            return toolError(
              'research_input_invalid: provide a public address and, when continuing, the returned continuation',
            )
          if (!sameConversation || current.userId !== bot.userId) return toolError(OWNER_ONLY)
          if (deps.sources && !(await deps.sources.authorize(owner))) return toolError(OWNER_ONLY)
          const active = deps.sources ? await deps.sources.store.get(owner) : null

          const address = input.data.url && new URL(input.data.url).href
          const monitored = !address || address === managed?.url

          // Never turn a stale or blocked source into a paid read. Unrelated pages still work.
          if ((monitored || address === active?.url) && active?.revision !== managed?.revision)
            return toolError('research_unavailable: the monitored source changed. Review it again.')
          if (managed && deps.sources && monitored) {
            if (!(await makerTurn(current, bot, deps))) return toolError(OWNER_ONLY)
            // A stored excerpt is never a continuation of a research service request.
            if (input.data.continuation)
              return toolError(
                'research_continuation_unavailable: a monitored source cannot continue a service read',
              )
            const source = await refreshSource(deps.sources, owner, managed, false)
            const answer =
              source && sourceAnswer(source, deps.sources.now(), input.data.requireCurrent === true)

            return answer?.ok
              ? toolResult(answer.answer)
              : toolError(
                  'research_unavailable: The monitored source could not be confirmed. Do not guess or fall back to another copy.',
                )
          }

          if (!input.data.url)
            return toolError(
              'research_unavailable: No monitored source is available for this Agent.',
            )
          if (input.data.requireCurrent)
            return toolError(
              'research_unavailable: This page is not a monitored source. Its current state could not be confirmed.',
            )

          return run({ kind: 'read', url: input.data.url, continuation: input.data.continuation })
        },
      }
    },
  }
}
