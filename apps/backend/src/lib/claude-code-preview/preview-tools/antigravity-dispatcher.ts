// Antigravity loads every MCP server's tool declarations into one session-wide budget of
// about 33.8 KB and silently drops whatever does not fit (#4148). The whole `nuphos-tools`
// surface is some 109 KB, so it used to be cut down to a hand-kept allowlist (#4517, #5021),
// which left most of Nuphos uncallable there. It gets this one tool instead: it names the
// others in its enum and runs them on request, for about a kilobyte of declaration (#5108).
import { mergeToolHandlers } from '../preview-tool-context'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'

type Definition = { name: string; description?: string; inputSchema?: unknown }

export const DISPATCH_TOOL = 'nuphos_tool'

/** What the agent needs to know to reach the tools this one stands in for. */
export const DISPATCH_INSTRUCTIONS =
  `Every tool below is called through \`${DISPATCH_TOOL}\`: pass \`query\` to search tools by ` +
  `name or description, pass a name as \`tool\` to read its description and input schema, then ` +
  `call \`${DISPATCH_TOOL}\` again with the same \`tool\` and its \`arguments\` to run it. ` +
  `The \`tool\` enum is the whole list, so no tool is missing here. `

function searchDefinitions(definitions: readonly Definition[], rawQuery: string) {
  const terms = rawQuery.trim().toLowerCase().split(/\s+/u).filter(Boolean)
  const matches = definitions
    .filter((entry) => {
      if (!terms.length) return true
      const haystack = `${entry.name} ${entry.description ?? ''}`.toLowerCase()

      return terms.every((term) => haystack.includes(term))
    })
    .map((entry) => ({
      name: entry.name,
      ...(entry.description ? { description: entry.description.slice(0, 200) } : {}),
    }))

  return { tools: matches, total: matches.length }
}

/** One tool standing in for all of `modules`, for a runtime that cannot declare them all. */
export function dispatcherModule(modules: readonly PreviewToolModule[]): PreviewToolModule {
  const definitions = modules.flatMap((module) => [...module.definitions]) as Definition[]

  return {
    definitions: [
      {
        name: DISPATCH_TOOL,
        description:
          'Search, inspect, or run a Nuphos tool. With `query` it searches tools by name and ' +
          "description; with `tool` alone it returns that tool's description and input schema; " +
          'with `tool` and `arguments` it runs the tool and returns its result. ' +
          // The rule the agent most needs before it reads any description here (#6575).
          'A question, choice or offer of a next step for the user goes in a ' +
          '`request_user_decision` card, never only in your reply or a `channel_post`.',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Search tools by name or description without loading full schemas.',
            },
            tool: { type: 'string', enum: definitions.map((definition) => definition.name) },
            arguments: {
              type: 'object',
              description: "The tool's own arguments, once you have read its input schema.",
            },
          },
        },
      },
    ],
    handlers: (ctx: PreviewToolContext) => {
      const handlers = mergeToolHandlers(modules, ctx)

      return {
        [DISPATCH_TOOL]: async (args) => {
          if (typeof args.query === 'string' && args.tool === undefined) {
            return toolResult(searchDefinitions(definitions, args.query))
          }
          const name = args.tool
          const definition =
            typeof name === 'string' ? definitions.find((entry) => entry.name === name) : undefined
          const handler = typeof name === 'string' ? handlers[name] : undefined

          if (!definition || !handler)
            return toolError(
              `There is no Nuphos tool named ${JSON.stringify(name)}. Pass \`query\` to search or pick from the \`tool\` enum.`,
            )
          if (args.arguments === undefined) return toolResult(definition)
          if (typeof args.arguments !== 'object' || args.arguments === null)
            return toolError(`\`arguments\` must be an object of ${definition.name}'s arguments.`)

          return handler(args.arguments as Record<string, unknown>)
        },
      }
    },
  }
}
