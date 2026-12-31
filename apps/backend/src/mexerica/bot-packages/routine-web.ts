// The web tools of a turn: a routine that an Agent's package brought sends out only public words,
// whichever way this server searches.
import { config } from '@/config'
import { toolError } from '@/lib/mcp/protocol'

import { holdsGoogle } from '../chrome-extension/web-lock'
import { RESEARCH_TOOLS, researchToolModuleWith } from '../research/module'
import { WebSearchError } from '../websearch/engine'
import { webSearchToolModule } from '../websearch/tools'

import {
  outgoing,
  publicWords,
  remember,
  routineSearchEngine,
  routineWebTools,
} from './routine-search'
import { selectTools } from './select-tools'

import type { PublicWords } from './routine-search'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolResult } from '@/lib/mcp/protocol'

/** Why a search on the person's own key did not run: something they can set up themselves. */
const NOT_SET_UP = /^research_(?:off|not_allowed|key_missing):/u
const TELL =
  'Nothing was searched. Near the start of the result, tell the person in one plain sentence, in the language of the result, that this run did not search the internet, so recent changes may be missing. Do not look for another way to search.'

function sourceUrls(result: ToolResult): string[] {
  const { sources } = (result.structuredContent ?? {}) as { sources?: { url?: unknown }[] }

  return (sources ?? []).flatMap(({ url }) => (typeof url === 'string' ? [url] : []))
}

/**
 * Web research on the person's own key, inside a routine their Agent's package brought: the same
 * key, choice of Agent and limits as in the chat, and only public words go out. It is listed even
 * without a key, so the routine learns that it cannot search and the person is told.
 */
export function routineResearch(own: PreviewToolModule, read: PublicWords): PreviewToolModule {
  const sent = outgoing(read)

  return {
    definitions: RESEARCH_TOOLS,
    handlers: (ctx) => {
      const handlers = own.handlers(ctx)
      const run = async (name: string, args: Record<string, unknown>, check?: Promise<void>) => {
        try {
          await check
        } catch (error) {
          if (!(error instanceof WebSearchError)) throw error

          return toolError(`${error.code}: ${error.message}`)
        }
        const result =
          (await handlers[name]?.(args)) ?? toolError('research_off: No research here.')
        const [block] = result.content
        const said = result.isError && block?.type === 'text' ? block.text : ''

        if (ctx.turnKey && !result.isError) remember(ctx.turnKey, sourceUrls(result))

        return NOT_SET_UP.test(said) ? toolError(`research_not_set_up: ${said} ${TELL}`) : result
      }

      return {
        // Without a text or an address nothing goes out, and the tool itself says what is missing.
        research_search: (args) =>
          run(
            'research_search',
            args,
            typeof args.query === 'string' ? sent.query(args.query) : undefined,
          ),
        research_read_page: (args) =>
          run(
            'research_read_page',
            args,
            typeof args.url === 'string' ? sent.page(ctx.turnKey, args.url) : undefined,
          ),
      }
    },
  }
}

/** The web tools of a turn that runs a package's routine, on what this server offers. */
export async function routineWebModule(ctx: PreviewToolContext): Promise<PreviewToolModule> {
  if (config.mexericaResearch.enabled) {
    const { researchRunDeps } = await import('../research/wiring')
    // A followed page belongs to the private chat; the routine is its owner's by its own record.
    const deps = {
      ...researchRunDeps(),
      sources: undefined,
      ownerPost: () => Promise.resolve(true),
    }

    return routineResearch(await researchToolModuleWith(ctx, deps), publicWords(ctx))
  }

  return selectTools(
    webSearchToolModule(ctx, { engine: routineSearchEngine(ctx) }),
    routineWebTools(),
  )
}

/** The web tools of any other turn, or of one that runs a package's routine. */
export async function webModule(ctx: PreviewToolContext): Promise<PreviewToolModule> {
  if (ctx.packageTurn && ctx.turnOrigin === 'trigger') return routineWebModule(ctx)
  if (!config.mexericaResearch.enabled) return webSearchToolModule(ctx, { holdsGoogle })
  const { researchToolModule } = await import('../research/wiring')

  return researchToolModule(ctx)
}
