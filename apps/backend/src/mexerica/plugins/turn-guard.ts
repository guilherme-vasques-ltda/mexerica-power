// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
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

/**
 * The only tools a turn may use after reading another service's data: reads, the confirmation
 * card, and the reply in the owner's private chat. Anything else, new tools included, is refused.
 */
export const AFTER_READ: Record<string, (args: Record<string, unknown>, chat?: string) => boolean> =
  {
    plugin_destinations: () => true,
    plugin_status: () => true,
    plugin_result: () => true,
    plugin_project_overview: () => true,
    plugin_project_thread: () => true,
    plugin_propose: () => true,
    plugin_local_finish: () => true,
    channel_read: () => true,
    channel_post: (args, chat) => Boolean(chat) && args.channelId === chat,
    team_directory: () => true,
    memory_get: () => true,
    skill_list: () => true,
    list_tasks: () => true,
    list_recent_conversations: () => true,
    read_conversation: () => true,
    list_session_resources: () => true,
    list_agent_runtimes: () => true,
    list_boxes: () => true,
    list_user_decisions: () => true,
    port_forward_list: () => true,
    wiki_search: () => true,
    wiki_read: () => true,
    bot_documents_list: () => true,
    bot_documents_read: () => true,
    render_chart: () => true,
    render_artifact: () => true,
  }
const REFUSAL =
  'Not available in a turn that read data through Mexerica Plugins: only reading and replying to the owner in the private chat are allowed. Tell the owner, in their language, to ask again in a new message if they want this done.'

/**
 * In a turn that read another service's data (a project or a result), the Bot only reads and
 * answers its owner in the private chat.
 */
export function guardProjectReads(
  modules: PreviewToolModule[],
  ctx: PreviewToolContext,
  store: Reads = mongoStore,
): PreviewToolModule[] {
  const { turnKey } = ctx

  // No plugin can run without its key, so no turn read anything.
  if (!turnKey || !config.byos.linear.encryptionKey) return modules
  const scope: Scope = { teamId: ctx.teamId, userId: ctx.userId }

  return modules.map((module) => ({
    definitions: module.definitions,
    handlers(current) {
      const handlers = module.handlers(current)

      return Object.fromEntries(
        Object.entries(handlers).map(([name, handler]): [string, ToolHandler] => [
          name,
          async (args) => {
            if (await store.readInTurn(scope, turnKey)) {
              const allowed = Object.hasOwn(AFTER_READ, name) ? AFTER_READ[name] : undefined
              const chat =
                name === 'channel_post'
                  ? await ownerBotChat(ctx.sessionId, ctx.userId).catch(() => undefined)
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
