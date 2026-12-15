import { agentConversations } from '@/lib/agent/db/shared'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { toolError } from '@/lib/mcp/protocol'
import { brandModules } from '@/mexerica/model-brand'
import { AFTER_READ } from '@/mexerica/plugins/turn-guard'

import { heldByVoice } from './origin'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

const REFUSAL =
  'Not available in a turn started from a live call: only reading and replying to the owner in the private chat are allowed. Tell the owner, in their language, to type the request in the app if they want this done.'

type Deps = {
  held: (sessionId: string) => Promise<boolean>
  ownerChat: (sessionId: string, userId: string) => Promise<string | undefined>
}

/**
 * The owner's one private chat with this Bot, and only that: a chat started as a group is not it,
 * even while the owner and the Bot are alone there, since anyone may be brought in.
 */
async function oneToOneChat(sessionId: string, userId: string) {
  const chat = await ownerBotChat(sessionId, userId)
  const group =
    chat && (await agentConversations().countDocuments({ sessionId: chat, group: true }))

  return chat && group === 0 ? chat : undefined
}

const real: Deps = { held: (sessionId) => heldByVoice(sessionId), ownerChat: oneToOneChat }

/** Reads that are not on the list of turn-guard.ts: what the Berga is asked for in a call. */
const READS_TOO: readonly string[] = ['berga_overview']

/**
 * The server's own tools ask nobody before they act, in any access mode. So in a conversation held
 * as started from a live call they are decided here, once, for all of them: only the tools a turn
 * may use after reading another service's data pass (reads, the confirmation card and the reply in
 * the owner's private chat; the same list, turn-guard.ts, and the Berga's overview). Anything else is refused, a tool added
 * later included, and so is every tool when it cannot be told whether the conversation is held.
 */
export function guardVoiceTurn(
  modules: PreviewToolModule[],
  ctx: Pick<PreviewToolContext, 'sessionId' | 'userId'>,
  deps: Deps = real,
): PreviewToolModule[] {
  return modules.map((module) => ({
    definitions: module.definitions,
    handlers(current) {
      const handlers = module.handlers(current)

      return Object.fromEntries(
        Object.entries(handlers).map(([name, handler]): [string, ToolHandler] => [
          name,
          async (args) => {
            if (await deps.held(ctx.sessionId).catch(() => true)) {
              if (READS_TOO.includes(name)) return handler(args)
              const allowed = Object.hasOwn(AFTER_READ, name) ? AFTER_READ[name] : undefined
              const chat =
                name === 'channel_post'
                  ? await deps.ownerChat(ctx.sessionId, ctx.userId).catch(() => undefined)
                  : undefined

              if (!allowed?.(args, chat)) return toolError(REFUSAL)
            }

            return handler(args)
          },
        ]),
      )
    },
  }))
}

/** Every tool module of a turn, as the agent gets them: guarded as above, then named as Mexerica's. */
export const heldBrandModules = (
  ctx: Pick<PreviewToolContext, 'sessionId' | 'userId'>,
  modules: PreviewToolModule[],
) => brandModules(guardVoiceTurn(modules, ctx))
