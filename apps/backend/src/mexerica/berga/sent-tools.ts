// Mexerica's own tools that reach people or services, held when a step asked again would do the
// same outside.
import { toolError } from '@/lib/mcp/protocol'

import { nativeToolConnector } from '../connector-usage/classify'
import { heldAgain } from '../destinations/guard'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

const reachesOut = (name: string) =>
  nativeToolConnector(name) !== null || /^(?:whatsapp|channel)_/u.test(name)

export function holdAgain(
  modules: PreviewToolModule[],
  ctx: PreviewToolContext,
  held = heldAgain,
): PreviewToolModule[] {
  const who = { sessionId: ctx.sessionId, userId: ctx.conversationOwnerUserId ?? ctx.userId }
  const wrap = ([name, handler]: [string, ToolHandler]): [string, ToolHandler] =>
    reachesOut(name)
      ? [
          name,
          async (args) => {
            const refused = await held(who, name, args)

            return refused ? toolError(refused) : handler(args)
          },
        ]
      : [name, handler]

  return modules.map((module) => ({
    definitions: module.definitions,
    handlers: (current) => Object.fromEntries(Object.entries(module.handlers(current)).map(wrap)),
  }))
}
