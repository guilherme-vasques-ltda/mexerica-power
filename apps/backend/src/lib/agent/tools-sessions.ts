// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica hooks */
import { config } from '@/config'
import { chatSettingsAvailable } from '@/mexerica/chat-settings/catalog-base'
import { tool } from 'ai'
import { z } from 'zod'

import { isBergaSession } from '@/mexerica/berga/marker'
import { isBotTopicSession } from '@/mexerica/bot-topics/root'
import { createBotFromMaker } from '@/mexerica/bot-from-maker'
import { mayReadChrome, REFUSED_READ } from '@/mexerica/chrome-extension/model-lock'
import { isReserved, projectBotOfSession, reservedRootOf } from '@/mexerica/reserved-bots/boundary'
import { reservedStub } from '@/mexerica/reserved-bots/stub'
import { updateSelfUnderCard } from '@/mexerica/chat-settings/self-edit'
import { ownersWordMissing } from '@/mexerica/owners-word'
import {
  confirmConversationListing,
  conversationAudienceFilter,
  discloseCompactConversation,
  discloseConversation,
} from '@/mexerica/search/conversation-excerpt-audience'
import { excerptArguments } from '@/mexerica/search/conversation-excerpt-page'

import { getSessionBypass } from './auto-mode/store'
import { botInstructions } from './bot-instructions'
import {
  credentialSourceOf,
  getConversations,
  getConversationTranscriptForAgent,
  liveTurnTranscriptLine,
  updateBotSelf,
} from './db'
import { getLiveTurn } from './live-turn'
import { MEXERIQUINHA_CHOICES, MEXERIQUINHA_ROLE_IDS } from './mexeriquinhas'
import { createCoordinationTools } from './tools-coordination'
import { renameConversationTool } from './tools-rename'
import { conversationSummary } from './tools-session-summary'
import { withLabel } from './tools-skilled/labeling'
import { fenceUntrusted } from './untrusted-content'

import type { ConversationAudience } from '@/mexerica/search/conversation-excerpt-audience'
import type { ExcerptArguments } from '@/mexerica/search/conversation-excerpt-page'

const LIST_DESCRIPTION =
  'List the most recent conversations in this workspace (newest first), optionally filtered by a substring of their title or first message. ' +
  'Pages with cursor — pass the returned next_cursor to continue. ' +
  'Use it when the user refers to an earlier conversation — "what did we decide last time", "the chat from this morning about billing", "that cluster we set up" — to find it by title, topic or recency before asking them to repeat themselves, then read_conversation to read it. ' +
  'Set bots to list only Bots, however long ago they were active: the way to find another Bot to message with send_message_to_thread.'

const READ_DESCRIPTION =
  "Read one conversation's transcript in compact form: one line per message (`#index role: text`), tool calls summarized as `[tool: name]`. " +
  'A Mexerica session link (`/teams/<team>/agent/<session_id>` or `mexerica://thread/<session_id>`) in a message names a conversation; pass its last segment as session_id. ' +
  'Plain transcript pages use the message index — pass the returned next_index to continue. Read only the window you need. ' +
  'A turn still running is the last line of the last page, marked in progress with its start and last update times, and returned in in_progress; once it ends it is replaced by the stored message. ' +
  "A Bot's current standing instructions are returned in full in instructions, whatever its transcript shows. " +
  'Turn termination records are returned separately in turn_diagnostics, even when transcript text is truncated; timestamps describe backend observations and missing fields were not recorded. ' +
  'Tool inputs/outputs are omitted by default to keep the transcript small; set include_tool_details only when the exact command or result matters.'

const FIND_DESCRIPTION =
  ' Set find to search stored message text in this conversation, newest first by the time each message was written. Use period with start and end timestamps with explicit UTC offsets for a date range. Include start and exclude end. ' +
  'Pass next_cursor as cursor with the same find and period to continue, even if a page has no hits. Use the returned passage in another call to read more around the match and nearby messages, where a condition may appear without the search words. ' +
  'Access and the matching message version are checked again when opening a passage. Search again if the message changed. If the messages disagree, say so and cite the conversation link and message times.'

const UPDATE_SELF_DESCRIPTION =
  'Change who you are, when this conversation is a Bot: your name, your face, or your standing instructions. ' +
  'People see the new name and face in the sidebar and titlebar; the instructions apply from your next turn. ' +
  'Use it when the person you work for tells you what you are for, what to call you, how to behave, or asks you to change any of that — draft the instructions from the conversation, in the second person, and send the whole new text. ' +
  'Pass only the fields that change. Only the owner of a Bot can change it, and a Task (a conversation without a face) cannot use it.'

const CREATE_BOT_DESCRIPTION =
  'Create a new Bot: a persistent agent with its own name, face and standing instructions, as "+ New Bot" does. ' +
  'Use it only when the person you work for explicitly asks for a new Bot; to delegate or background work, use create_thread instead. ' +
  'Only available for conversations owned by the current actor. ' +
  'The Bot belongs to that person and is their 1:1 chat with it; it starts idle on their default agent, in your own permission mode. ' +
  'Pass instructions in the second person, drafted from what they asked for. Returns its session_id.'

export function createSessionTools(
  userId: string,
  conversationId: string,
  teamId: string | null | undefined,
  readAudience?: (use?: 'list') => Promise<ConversationAudience | null>,
): Record<string, ReturnType<typeof withLabel>> {
  if (!teamId) return {}

  const listShape = {
    limit: z.number().int().min(1).max(30).optional().describe('Max conversations (default 15).'),
    cursor: z.string().min(1).max(64).optional().describe('next_cursor from the previous page.'),
    search: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe('Substring to match against conversation titles / first messages.'),
    scope: z
      .enum(['mine', 'team'])
      .optional()
      .describe(
        "'mine' (default) lists only the user's conversations; 'team' lists every teammate's.",
      ),
    children: z
      .boolean()
      .optional()
      .describe("true lists only this conversation's sub-agents (threads nested under it)."),
    bots: z.boolean().optional().describe('true lists only Bots (conversations with a face).'),
  }
  const list_recent_conversations = withLabel(
    tool({
      description: LIST_DESCRIPTION,
      inputSchema: z.object(listShape),
      execute: async ({ limit, search, scope, cursor, children, bots }) => {
        if (await isBotTopicSession(conversationId)) return { conversations: [], next_cursor: null }
        const audience = await readAudience?.('list')

        if (audience === null) return { conversations: [], next_cursor: null }
        const { conversations, nextCursor } = await getConversations(userId, {
          teamId,
          limit: limit ?? 15,
          search,
          // Sub-agents are the user's own threads, so children stays owner-scoped.
          scope: children ? 'mine' : (scope ?? 'mine'),
          cursor,
          bots,
          ...(children ? { parentSessionId: conversationId } : {}),
          // Mexerica (MEP-1574): what is inside another Bot's reserved boundary is not listed.
          reservedFrom: conversationId,
          ...(audience ? { audienceFilter: conversationAudienceFilter(audience) } : {}),
        })
        const confirmed = audience
          ? await confirmConversationListing(
              conversations,
              userId,
              teamId,
              conversationId,
              audience,
              Boolean(search?.trim()),
            )
          : conversations
        const own = confirmed.some(isReserved) ? await reservedRootOf(conversationId) : null
        const latest = await readAudience?.('list')
        const visible =
          latest === undefined
            ? confirmed
            : confirmed.filter((row) => discloseConversation(row, latest))

        const told = await mayReadChrome(
          conversationId,
          visible.flatMap((c) => (c.checkpoint ? [c.sessionId] : [])),
        )

        return {
          conversations: visible.map((c) =>
            isReserved(c) && c.sessionId !== own
              ? reservedStub(c)
              : conversationSummary(
                  told ? c : { ...c, checkpoint: undefined },
                  userId,
                  conversationId,
                  latest?.kind !== 'shared',
                ),
          ),
          next_cursor:
            visible.length === conversations.length && latest?.kind === audience?.kind
              ? nextCursor
              : null,
        }
      },
    }),
    listShape,
  )

  const readShape = {
    session_id: z.string().min(1).max(128).describe('Conversation to read.'),
    from_index: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe('Message index for plain transcript pages (default 0). Use cursor for find.'),
    limit: z.number().int().min(1).max(60).optional().describe('Messages per page (default 40).'),
    include_tool_details: z
      .boolean()
      .optional()
      .describe('Include tool call inputs and outputs (clipped). Default false.'),
  }
  const excerptSearch = config.mexericaSearch.conversationExcerpts
  const readArguments = excerptSearch ? { ...readShape, ...excerptArguments } : readShape
  const schema = z.object(readArguments)
  const read_conversation = withLabel(
    tool({
      description: READ_DESCRIPTION + (excerptSearch ? FIND_DESCRIPTION : ''),
      inputSchema: schema,
      execute: async (args) => {
        const {
          session_id,
          from_index,
          limit,
          include_tool_details,
          find,
          period,
          cursor,
          passage: reference,
        } = args as z.output<typeof schema> & ExcerptArguments

        if (!(await mayReadChrome(conversationId, [session_id]))) return { error: REFUSED_READ }
        if (excerptSearch && (find || reference || period || cursor)) {
          if (reference ? find || period || cursor || from_index !== undefined : !find)
            return { error: 'Use find with search options or open a passage on its own.' }
          const { readConversationExcerpts } =
            await import('@/mexerica/search/conversation-excerpts')

          return readConversationExcerpts(
            {
              viewer: userId,
              teamId,
              fromSession: conversationId,
              sessionId: session_id,
              audience: readAudience ?? (async () => null),
            },
            reference ?? { find: find!, fromIndex: from_index, limit, period, cursor },
          )
        }
        // A person's BERGA chat is theirs alone: no other agent reads it.
        if (
          session_id !== conversationId &&
          ((await isBergaSession(session_id)) || (await isBotTopicSession(conversationId)))
        )
          return { error: 'Conversation not found or not readable in this workspace.' }
        const page = await getConversationTranscriptForAgent(userId, {
          teamId,
          sessionId: session_id,
          requestingSessionId: conversationId,
          fromIndex: from_index,
          limit: limit ?? 40,
          includeToolDetails: include_tool_details,
          ...(readAudience
            ? {
                canDisclose: async (target) =>
                  discloseCompactConversation(target, await readAudience()),
              }
            : {}),
        })

        if (!page) return { error: 'Conversation not found or not readable in this workspace.' }
        const running =
          page.nextIndex === null
            ? await getLiveTurn(page.conversation.userId, page.conversation.sessionId)
            : null
        // The final message is stored a moment before the run's frames say
        // so; an assistant message stored since the turn began is that one.
        const live =
          running?.startedAt &&
          page.lastAssistantAt &&
          page.lastAssistantAt.getTime() >= Date.parse(running.startedAt)
            ? null
            : running
        const lines = live
          ? [
              ...page.lines,
              liveTurnTranscriptLine(page.conversation.messageCount, live, {
                includeToolDetails: include_tool_details,
              }),
            ]
          : page.lines

        return {
          session_id: page.conversation.sessionId,
          title: page.conversation.title,
          created_at: page.conversation.createdAt.toISOString(),
          message_count: page.conversation.messageCount,
          ...(session_id === conversationId ? { is_current_conversation: true } : {}),
          ...(page.conversation.instructions
            ? page.conversation.kind === 'channel'
              ? // Members' words, fenced as channel_read does.
                {
                  sharedInstructions: fenceUntrusted(
                    'channel-setup',
                    page.conversation.instructions,
                    '',
                  ),
                }
              : { instructions: page.conversation.instructions }
            : {}),
          turn_diagnostics: page.turnDiagnostics,
          ...(live
            ? {
                in_progress: {
                  index: page.conversation.messageCount,
                  started_at: live.startedAt,
                  last_update_at: live.updatedAt,
                },
              }
            : {}),
          transcript: lines.join('\n'),
          next_index: page.nextIndex,
        }
      },
    }),
    readArguments,
  )

  const updateSelfShape = {
    onboardingComplete: z
      .literal(true)
      .optional()
      .describe(
        'Finish initial setup only after the person confirms your ongoing responsibilities. Include complete standing instructions. Answer or withdraw remaining setup questions first.',
      ),
    name: z.string().trim().min(1).max(120).optional().describe('Your new name, 1–120 characters.'),
    avatar: z
      .enum(MEXERIQUINHA_ROLE_IDS)
      .optional()
      // create_bot is always offered beside this tool and lists every role; one list a turn.
      .describe(
        "Your new face, by role id: the same ids and roles listed for create_bot's avatar.",
      ),
    instructions: botInstructions
      .optional()
      .describe('Your complete standing instructions, replacing the old ones. Empty clears them.'),
  }
  const update_self = withLabel(
    tool({
      description: chatSettingsAvailable()
        ? 'Finish active setup with onboardingComplete and the exact persisted instructions after all answers. For changes use mexerica_settings_propose and its approval card.'
        : UPDATE_SELF_DESCRIPTION,
      inputSchema: z.object(updateSelfShape),
      execute: async ({ name, avatar, instructions, onboardingComplete }) => {
        if (onboardingComplete && !instructions?.trim())
          return {
            error: 'Include the confirmed responsibilities in instructions to finish onboarding.',
          }
        const update = {
          ...(name === undefined ? {} : { title: name }),
          ...(avatar === undefined ? {} : { avatar }),
          ...(instructions === undefined ? {} : { instructions }),
          ...(onboardingComplete ? { botOnboarding: 'completed' as const } : {}),
        }

        if (Object.keys(update).length === 0) return { error: 'Pass at least one field to change.' }
        const changes = await updateSelfUnderCard(
          { sessionId: conversationId, userId, teamId },
          update,
        )

        if (typeof changes === 'string') return { error: changes }
        if (!changes) {
          return {
            error:
              'The Bot could not be updated. It must belong to this person and team; finishing onboarding also requires active setup with no unanswered preference questions.',
          }
        }

        return { updated: Object.keys(update) }
      },
    }),
    updateSelfShape,
  )

  const createBotShape = {
    name: z.string().trim().min(1).max(120).describe('Its name, 1–120 characters.'),
    avatar: z
      .enum(MEXERIQUINHA_ROLE_IDS)
      .optional()
      .describe(`Its face, by role. One of: ${MEXERIQUINHA_CHOICES}; one is picked otherwise.`),
    instructions: botInstructions
      .optional()
      .describe('Its standing instructions, in the second person.'),
    public: z
      .boolean()
      .optional()
      .describe(
        'Whether teammates may find it, add it to chats and message it directly. Defaults to false; set it only when the user asks.',
      ),
  }
  const create_bot = withLabel(
    tool({
      description: CREATE_BOT_DESCRIPTION,
      inputSchema: z.object(createBotShape),
      execute: async ({ name, avatar, instructions, public: visible = false }) => {
        if (await isBotTopicSession(conversationId))
          return { error: 'A private topic cannot create a Bot.' }
        // The same rule as create_thread: only in your own conversation.
        const { authorizeThreadActor } = await import('./thread-bridge')

        await authorizeThreadActor({ userId, teamId, sessionId: conversationId })
        // Mexerica (MEP-1974): it would be born outside the project, without the project's limits.
        if (await projectBotOfSession(conversationId))
          return {
            error:
              'A project’s Bot, and the work it opened, cannot create another Bot. Use create_thread: that work stays in the project.',
          }
        const refused = visible && (await ownersWordMissing({ sessionId: conversationId, teamId }))

        if (refused) return { error: refused }
        // Never more access than the caller has, as create_thread does.
        const [bypass, maker] = await Promise.all([
          getSessionBypass(conversationId, userId),
          credentialSourceOf(conversationId),
        ])
        const made = {
          source: { via: 'create_bot' as const, sessionId: conversationId },
          credentialAccess: maker?.credentialAccess ?? null,
          title: name,
          avatar,
          public: visible,
        }
        const bot = await createBotFromMaker(maker, userId, teamId, bypass, made, conversationId)
        const saved =
          !instructions || (await updateBotSelf(bot.sessionId, userId, teamId, { instructions }))

        return {
          session_id: bot.sessionId,
          name: bot.title,
          avatar: bot.avatar,
          public: bot.public,
          full_access: bypass,
          ...(saved ? {} : { error: 'The Bot was created, but its instructions were not saved.' }),
          _links: { web: `/teams/${teamId}/agent/${bot.sessionId}` },
        }
      },
    }),
    createBotShape,
  )

  return {
    ...createCoordinationTools(userId, conversationId, teamId),
    list_recent_conversations,
    read_conversation,
    rename_conversation: renameConversationTool(userId, conversationId, teamId),
    update_self,
    create_bot,
  }
}
