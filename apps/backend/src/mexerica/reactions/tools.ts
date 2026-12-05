// The bot gets message_react only when reactions are on for its owner and for the person
// driving the turn. Off, the module is dropped whole, handler included, so the tool cannot be
// called by name; on, its handler asks again on each call, from the conversation's own owner.
import { getConversationBySessionId } from '@/lib/agent/db'
import { toolError } from '@/lib/mcp/protocol'

import { turnReactionMode } from './settings'

import type { ReactionSettingsDeps } from './settings'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

export const REACT_TOOL = 'message_react'

export const REACTIONS_OFF = 'Reactions are turned off for this conversation.'

export type ReactionToolDeps = ReactionSettingsDeps & {
  ownerOf?: (sessionId: string) => Promise<string | undefined>
}

type ToolContext = Pick<PreviewToolContext, 'userId' | 'conversationOwnerUserId' | 'sessionId'>

const declares = (module: PreviewToolModule, name: string) =>
  module.definitions.some((definition) => (definition as { name?: unknown }).name === name)

const conversationOwner = async (sessionId: string) =>
  (await getConversationBySessionId(sessionId))?.userId

function ownerChecked(module: PreviewToolModule, deps?: ReactionToolDeps): PreviewToolModule {
  return {
    ...module,
    handlers: (ctx) => {
      const handlers = module.handlers(ctx)
      const react = handlers[REACT_TOOL]

      if (!react) return handlers

      return {
        ...handlers,
        [REACT_TOOL]: async (args) => {
          const owner = await (deps?.ownerOf ?? conversationOwner)(ctx.sessionId).catch(() => null)

          if (!owner || (await turnReactionMode(owner, ctx.userId, deps)) !== 'on')
            return toolError(REACTIONS_OFF)

          return react(args)
        },
      }
    },
  }
}

export async function withReactionTools(
  modules: PreviewToolModule[],
  ctx: ToolContext,
  deps?: ReactionToolDeps,
): Promise<PreviewToolModule[]> {
  const owner = ctx.conversationOwnerUserId ?? ctx.userId

  if ((await turnReactionMode(owner, ctx.userId, deps)) !== 'on')
    return modules.filter((module) => !declares(module, REACT_TOOL))

  return modules.map((module) =>
    declares(module, REACT_TOOL) ? ownerChecked(module, deps) : module,
  )
}
