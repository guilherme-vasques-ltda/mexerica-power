import { z } from 'zod'

import { config } from '@/config'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { createWebSearchEngine, WebSearchError } from './engine'
import { WEB_OUTSIDE_WARNING } from './sanitize'
import { SOCIAL_PLATFORMS } from './schema'

import type { WebSearchEngine, WebSearchEngineDeps } from './engine'
import type { MexericaWebsearchSettings } from '@/config/mexerica-websearch'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

const webSearchInput = z
  .object({
    query: z.string().trim().min(1).max(500),
    count: z.number().int().min(1).max(10).optional(),
    days: z.number().int().min(1).max(365).optional(),
  })
  .strict()

const webFetchInput = z
  .object({
    url: z.string().trim().url().max(2048),
  })
  .strict()

const socialSearchInput = z
  .object({
    platform: z.enum(SOCIAL_PLATFORMS),
    query: z.string().trim().min(1).max(500),
    count: z.number().int().min(1).max(10).optional(),
    days: z.number().int().min(1).max(365).optional(),
  })
  .strict()

const NONE_MODULE: PreviewToolModule = { definitions: [], handlers: () => ({}) }

const DEFINITIONS = [
  {
    name: 'web_search',
    description: `Search the public web using a free-first provider chain. ${WEB_OUTSIDE_WARNING}`,
    inputSchema: toolInputJsonSchema(webSearchInput),
  },
  {
    name: 'web_fetch',
    description: `Fetch and extract readable text from a public http/https URL (SSRF-guarded). ${WEB_OUTSIDE_WARNING}`,
    inputSchema: toolInputJsonSchema(webFetchInput),
  },
  {
    name: 'social_search',
    description: `Search public social discussions on X, Reddit, or Hacker News. ${WEB_OUTSIDE_WARNING}`,
    inputSchema: toolInputJsonSchema(socialSearchInput),
  },
] as const

export type WebSearchToolDeps = WebSearchEngineDeps & {
  engine?: WebSearchEngine
  config?: MexericaWebsearchSettings
}

function executionScope(ctx: PreviewToolContext) {
  return {
    userId: ctx.conversationOwnerUserId ?? ctx.userId,
    actorUserId: ctx.userId,
    teamId: ctx.teamId,
    sessionId: ctx.sessionId,
    turnKey: ctx.turnKey,
  }
}

function formatToolError(error: unknown) {
  if (error instanceof WebSearchError) {
    return toolError(
      JSON.stringify({ code: error.code, message: error.message, attempts: error.attempts }),
    )
  }

  return toolError('Web search failed.')
}

/** Exposes `web_search`, `web_fetch`, and `social_search` native MCP tools when `MEXERICA_WEBSEARCH=true`. */
export function webSearchToolModule(
  ctx: PreviewToolContext,
  deps: WebSearchToolDeps = {},
): PreviewToolModule {
  const settings = deps.config ?? config.mexericaWebsearch

  if (!settings.enabled) return NONE_MODULE
  const engine = deps.engine ?? createWebSearchEngine({ ...deps, config: settings })

  return {
    definitions: DEFINITIONS,
    handlers(current): Record<string, ToolHandler> {
      if (
        current.userId !== ctx.userId ||
        current.teamId !== ctx.teamId ||
        current.sessionId !== ctx.sessionId ||
        current.turnKey !== ctx.turnKey
      ) {
        return {}
      }

      const scope = executionScope(current)

      return {
        web_search: async (args) => {
          const parsed = webSearchInput.safeParse(args)

          if (!parsed.success) return toolError('Invalid web_search arguments.')
          try {
            return toolResult(await engine.search(parsed.data, scope))
          } catch (error) {
            return formatToolError(error)
          }
        },
        web_fetch: async (args) => {
          const parsed = webFetchInput.safeParse(args)

          if (!parsed.success) return toolError('Invalid web_fetch arguments.')
          try {
            return toolResult(await engine.fetchPage(parsed.data, scope))
          } catch (error) {
            return formatToolError(error)
          }
        },
        social_search: async (args) => {
          const parsed = socialSearchInput.safeParse(args)

          if (!parsed.success) return toolError('Invalid social_search arguments.')
          try {
            return toolResult(await engine.searchSocial(parsed.data, scope))
          } catch (error) {
            return formatToolError(error)
          }
        },
      }
    },
  }
}
