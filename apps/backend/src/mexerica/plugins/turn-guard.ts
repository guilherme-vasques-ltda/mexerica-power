// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { agentMessages, getConversationBySessionId } from '@/lib/agent/db'
import { oneToOneChat } from '@/mexerica/one-to-one-chat'
import { nuphosToolName, parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import {
  awaitPreviewDecision,
  registerPreviewWait,
} from '@/lib/claude-code-preview/decision-waiter'
import { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'
import { toolError } from '@/lib/mcp/protocol'
import { renameAsks } from '@/mexerica/act-alone/rename'
import { refuseExecution } from '@/mexerica/berga/permission'
import { externalReadRevision } from '@/mexerica/mcp-discovery/external-read'
import { ownerTypedSince } from '@/mexerica/owner-typed'
import { onceOnly } from '@/mexerica/turn-guards/once-only'
import { heldByVoice } from '@/mexerica/voice/relay/origin'
import { getSessionBypass } from '@/lib/agent/auto-mode/store'

import { autoStore } from './auto-store'
import { mongoStore } from './store'

import type { Scope } from './contract'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { ToolHandler } from '@/lib/mcp/protocol'

type Reads = Pick<typeof mongoStore, 'readInTurn' | 'sessionReadAt'>

/**
 * The only tools a turn may use after reading another service's data: reads, the confirmation
 * card, and the reply in the owner's private chat. Nothing here runs, fetches or sends anything
 * by itself; anything else, new tools and anything that renders active content included, is
 * refused.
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
  }
/**
 * The only tools that bring no text written by others: the plan's own. A turn sends by rule only
 * while every tool it ran is here; any other one (a search, a document, MCP, a native or new
 * tool) leaves its plans on the card.
 */
export const AUTO_SAFE: ReadonlySet<string> = new Set([
  'plugin_destinations',
  'plugin_status',
  'plugin_propose',
  'plugin_local_finish',
])
const REFUSAL =
  'Not available in a turn that read data through Mexerica Plugins: only reading and replying to the owner in the private chat are allowed. Tell the owner, in their language, to ask again in a new message if they want this done.'
const EXTERNAL_REFUSAL =
  'This turn read external data. It can only read or reply privately to its owner. Ask the owner to start a new message for other actions.'

/**
 * In a turn that read another service's data (a project or a result), the Bot only reads and
 * answers its owner in the private chat. So does every turn after it that its owner did not type:
 * one the runtime starts by itself (a scheduled wakeup, a Task coming back, a Trigger) still has
 * what was read, with or without a turn key of its own. The same rule as `pluginTurnRead` below.
 */
export function guardProjectReads(
  modules: PreviewToolModule[],
  ctx: PreviewToolContext,
  store: Reads = mongoStore,
): PreviewToolModule[] {
  const { turnKey } = ctx

  // No plugin can run without its key, so no turn read anything.
  if (!config.byos.linear.encryptionKey && !config.localStack) return modules
  const scope: Scope = { teamId: ctx.teamId, userId: ctx.userId }
  // Through Mexerica Plugins: in this turn, or in an earlier one with nothing typed by the owner since.
  const read = async () =>
    Boolean(config.byos.linear.encryptionKey) &&
    (Boolean(turnKey && (await store.readInTurn(scope, turnKey))) ||
      (await readSinceOwnerTyped(scope, ctx.sessionId, store)))

  return modules.map((module) => ({
    definitions: module.definitions,
    handlers(current) {
      const handlers = module.handlers(current)

      return Object.fromEntries(
        Object.entries(handlers).map(([name, handler]): [string, ToolHandler] => [
          name,
          async (args) => {
            const external =
              config.localStack &&
              Boolean(turnKey) &&
              Boolean(
                await externalReadRevision(
                  {
                    ...scope,
                    actorId: ctx.conversationOwnerUserId ?? ctx.userId,
                    sessionId: ctx.sessionId,
                  },
                  turnKey ?? '',
                ).catch(() => 'unavailable'),
              )

            if (external || (await read())) {
              const allowed = Object.hasOwn(AFTER_READ, name) ? AFTER_READ[name] : undefined
              const chat =
                name === 'channel_post'
                  ? await oneToOneChat(ctx.sessionId, ctx.userId).catch(() => undefined)
                  : undefined

              if (!allowed?.(args, chat)) return toolError(external ? EXTERNAL_REFUSAL : REFUSAL)
            }
            if (turnKey && !AUTO_SAFE.has(name)) {
              const marked = await autoStore.markUntrusted(scope, turnKey).then(
                () => true,
                () => false,
              )

              if (!marked) return toolError('Not available right now. Try again in a moment.')
            }

            return handler(args)
          },
        ]),
      )
    },
  }))
}

/**
 * Whether the conversation read data through Mexerica Plugins in its current turn, or in any turn
 * since its owner last wrote: a turn the runtime starts on its own (a scheduled wakeup, a
 * background task coming back) still has what was read.
 */
export async function pluginTurnRead(conversationId: string, store: Reads = mongoStore) {
  if (!config.byos.linear.encryptionKey) return false
  const doc = await getConversationBySessionId(conversationId)

  if (!doc) return false
  const scope = { teamId: doc.teamId ?? '', userId: doc.userId }
  const turnKey = doc.claudeCodePreviewContext?.activeTurnKey

  if (turnKey && (await store.readInTurn(scope, turnKey))) return true

  return readSinceOwnerTyped(scope, conversationId, store)
}

/**
 * Whether this turn is one that may only read and reply (the two reasons of `guardProjectReads`),
 * for a tool that is decided before that guard is reached. What cannot be told counts as read.
 */
export async function turnOnlyReads(
  ctx: Pick<PreviewToolContext, 'sessionId' | 'userId'> & Partial<PreviewToolContext>,
): Promise<boolean> {
  const external =
    config.localStack &&
    (!ctx.turnKey ||
      !ctx.teamId ||
      Boolean(
        await externalReadRevision(
          {
            teamId: ctx.teamId,
            actorId: ctx.conversationOwnerUserId ?? ctx.userId,
            sessionId: ctx.sessionId,
          },
          ctx.turnKey,
        ).catch(() => 'unavailable'),
      ))

  return external || pluginTurnRead(ctx.sessionId).catch(() => true)
}

/** Whether the conversation read plugin data in a turn that is over, and its owner has not typed since. */
async function readSinceOwnerTyped(
  scope: Scope,
  conversationId: string,
  store: Pick<Reads, 'sessionReadAt'>,
) {
  const at = await store.sessionReadAt(scope, conversationId)

  if (!at) return false

  // Only a request the owner typed in an app lifts it, never a message stored as theirs (owner-typed.ts).
  return !(await ownerTypedSince(conversationId, at))
}

/** A call to the Mexerica tools: the allowlist above already decides it inside the turn. */
export function mexericaToolCall(
  toolCall: OpenAbPermissionRequest['toolCall'],
  known?: { mcpToolName?: string },
) {
  const update = parseToolUpdate(toolCall.toolCallId, { ...toolCall })

  return update.kind === 'tool' && Boolean(nuphosToolName(update.mcpToolId) ?? known?.mcpToolName)
}

type PermissionInput = Parameters<typeof handleOpenAbPermissionRequest>[0]
type PermissionDeps = NonNullable<Parameters<typeof handleOpenAbPermissionRequest>[1]>
const bridgeDeps: PermissionDeps = {
  getSessionBypass,
  refuseExecution,
  renameAsks,
  registerWait: registerPreviewWait,
  awaitDecision: awaitPreviewDecision,
}

async function readExternalData(sessionId: string) {
  if (!config.localStack) return false
  const conversation = await getConversationBySessionId(sessionId)

  if (!conversation?.teamId) return false

  return Boolean(
    await externalReadRevision(
      { teamId: conversation.teamId, actorId: conversation.userId, sessionId },
      conversation.claudeCodePreviewContext?.activeTurnKey,
    ),
  )
}

/**
 * The permission bridge, except where the person decides every call themselves, in any access mode:
 * after a plugin read (native and MCP calls, with the reason on the card; Mexerica tools keep their
 * own allowlist), and in a conversation held as started from a live call (every call). There the
 * card offers no standing answer: allow once, or refuse (turn-guards/once-only.ts), and neither does a
 * card for a Mexerica tool after a read. A conversation
 * that cannot be told to be held or not is held, and a held one is always asked: the rule that lets
 * an automatic turn read and answer where it was called does not apply to it.
 */
export async function permissionAfterPluginRead(
  input: PermissionInput,
  deps: {
    turnRead?: (conversationId: string) => Promise<boolean>
    held?: (conversationId: string) => Promise<boolean>
    bridge?: PermissionDeps
  } = {},
) {
  const turnRead = deps.turnRead ?? pluginTurnRead
  const own = mexericaToolCall(input.request.toolCall, input.knownTool)
  // A native or MCP call leaves the turn's plans on the card; unmarked, the person decides it.
  // Without the key no plugin, and so no rule, can run (guardProjectReads).
  const unmarked =
    !own &&
    Boolean(config.byos.linear.encryptionKey) &&
    (await autoStore.markConversation(input.conversationId).then(
      () => false,
      () => true,
    ))
  const external = await readExternalData(input.conversationId).catch(() => true)
  const afterRead = (await turnRead(input.conversationId).catch(() => true)) || external || unmarked
  // A Mexerica tool is decided by the allowlist above, so the access mode still answers for it.
  const read = afterRead && !own
  const held = await (deps.held ?? heldByVoice)(input.conversationId).catch(() => true)
  const bridge = deps.bridge ?? bridgeDeps

  if (!afterRead && !held) return handleOpenAbPermissionRequest(input, bridge)
  const { reads: _reads, ...asked } = input
  // A held conversation is never an automatic turn that may act where it was called: it asks.
  const { run: _run, ...attended } = asked
  const rest = held ? attended : asked

  return handleOpenAbPermissionRequest(
    {
      ...rest,
      request: { ...input.request, options: onceOnly(input.request.options) },
      emit: (frame) =>
        input.emit(
          read && frame.type === 'authorization-decision' && frame.decision === 'require_auth'
            ? { ...frame, reason: external ? 'after_external_read' : 'after_plugin_read' }
            : frame,
        ),
    },
    // Full Access does not skip this question.
    read || held ? { ...bridge, getSessionBypass: async () => false } : bridge,
  )
}
