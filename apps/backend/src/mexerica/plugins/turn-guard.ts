// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { toolError } from '@/lib/mcp/protocol'

import { mongoStore } from './store'

import type { Scope } from './contract'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

type Reads = Pick<typeof mongoStore, 'readInTurn'>

/** Tools that write where someone else could read later. Arguments decide for a few. */
const SHARED: Record<string, (args: Record<string, unknown>, privateChat?: string) => boolean> = {
  save_memory: (args) => args.scope !== 'personal',
  bot_documents_create: () => true,
  bot_documents_patch: () => true,
  update_self: () => true,
  channel_create: () => true,
  channel_invite: () => true,
  channel_post: (args, privateChat) => !privateChat || args.channelId !== privateChat,
}
const REFUSAL =
  'Not available in a turn that read conversations of a project through Mexerica Plugins. Reply to the owner in the private chat only; do not copy what you read anywhere else.'

/**
 * In a turn that read another service's project, the Bot writes only to its owner's private
 * chat: no team memory, documents, self-instructions or other chats.
 */
export function guardProjectReads(
  modules: PreviewToolModule[],
  ctx: PreviewToolContext,
  store: Reads = mongoStore,
): PreviewToolModule[] {
  const { turnKey } = ctx

  if (!turnKey) return modules
  const scope: Scope = { teamId: ctx.teamId, userId: ctx.userId }

  return modules.map((module) => ({
    definitions: module.definitions,
    handlers(current) {
      const handlers = module.handlers(current)

      return Object.fromEntries(
        Object.entries(handlers).map(([name, handler]): [string, ToolHandler] => {
          const shared = SHARED[name]

          if (!shared) return [name, handler]

          return [
            name,
            async (args) => {
              if (await store.readInTurn(scope, turnKey)) {
                const chat =
                  name === 'channel_post'
                    ? await ownerBotChat(ctx.sessionId, ctx.userId).catch(() => undefined)
                    : undefined

                if (shared(args, chat)) return toolError(REFUSAL)
              }

              return handler(args)
            },
          ]
        }),
      )
    },
  }))
}
