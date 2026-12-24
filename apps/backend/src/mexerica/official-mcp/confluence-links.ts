import { getConversationBySessionId } from '@/lib/agent/db'
import { generalAccessOf } from '@/lib/agent/db/access'
import { agentMessages } from '@/lib/agent/db/shared'
import { liveChannels } from '@/lib/agent/live-channels'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { signedInOwnerPost } from '@/mexerica/engine/topic-turn'
import { oneToOneChat } from '@/mexerica/one-to-one-chat'
import { botAudience } from '@/mexerica/plugins/audience'

import { noOtherBotReads } from './page-rooms'
import { confluenceProviders } from './providers-confluence'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { Filter } from 'mongodb'

/** One Confluence Cloud page, as its full address names it. */
export type ConfluencePage = { site: string; space: string; id: string }

type Where = { sessionId: string; owner: string }

const SITE = /^[a-z0-9][a-z0-9-]*\.atlassian\.net$/u
const PATH = /^\/wiki\/spaces\/(~?[\w:.-]{1,255})\/pages\/(?:edit-v2\/)?(\d{1,20})(?:\/[^/]*)?\/?$/u
const LINK = /https:\/\/[^\s<>"'`()[\]{}|\\]+/gu
const MAX_MESSAGES = 50

/**
 * The page an address names, only when it says the site, the space and the page: a short link, a
 * search, a space's home, a blog post or a custom domain does not.
 */
export function confluencePage(address: string): ConfluencePage | null {
  if (address.length > 2048 || !URL.canParse(address)) return null
  const url = new URL(address)

  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null
  if (!SITE.test(url.hostname)) return null
  const match = PATH.exec(url.pathname.replace(/%7e/giu, '~'))

  return match ? { site: url.hostname, space: match[1]!, id: match[2]! } : null
}

export const samePage = (a: ConfluencePage, b: ConfluencePage) =>
  a.site === b.site && a.id === b.id && a.space.toLowerCase() === b.space.toLowerCase()

/** Whether the owner wrote it in the app: not a Bot, a guest, a CLI key or the answer to a card. */
function writtenBy(row: AgentMessage, owner: string) {
  const meta = parseMessageMetadata(row.metadata)

  return (
    meta?.source === 'nuphos' &&
    meta.sender.type === 'user' &&
    meta.sender.id === owner &&
    !meta.sender.onBehalfOf &&
    !row.metadata?.unattested &&
    !row.metadata?.cliTokenId &&
    !row.metadata?.sourceSessionId &&
    !row.metadata?.requestId &&
    !row.origin &&
    !row.turnKind &&
    !row.turnOrigin
  )
}

/**
 * Whether this is the owner's 1:1 chat with the Bot, always was, and nobody else reads what the Bot
 * says in any chat: it keeps one session for all of them. The Bot's own access has to be private too.
 */
async function onlyForOwner(chat: string, bot: AgentConversation, owner: string) {
  const { sessionId, teamId, participantIds } = bot

  if (!teamId || generalAccessOf(bot) !== 'none') return false
  if (participantIds?.some((id) => id !== owner)) return false
  if ((await oneToOneChat(sessionId, owner)) !== chat) return false
  const [room, audience, alone] = await Promise.all([
    getConversationBySessionId(chat),
    botAudience({ teamId, userId: owner }, sessionId),
    noOtherBotReads(sessionId),
  ])

  return (
    alone &&
    audience === 'owner' &&
    room !== null &&
    !room.externalBotPrivateRoom &&
    !room.externalBotDirectLink &&
    !room.timelineEvents?.some(({ kind }) => kind.startsWith('participant_'))
  )
}

/**
 * The owner's messages this turn may take a link from, proved by the server rather than by how they
 * are labelled: an outside client signed in as the owner writes with the same label. Any post typed
 * in the signed-in app in the 1:1 chat with the Bot, while the turn answers one of them. A task can
 * be shared at any time, what was read included, so it opens nothing.
 */
async function typedByOwner({
  sessionId,
  owner,
}: Where): Promise<(Filter<AgentMessage> & { sessionId: string }) | null> {
  const [conversation, run] = await Promise.all([
    getConversationBySessionId(sessionId),
    activeRunForSession(owner, sessionId),
  ])
  const source = conversation?.claudeCodePreviewContext?.notebookSource

  if (!conversation || !source || run?.actorUserId !== owner || run.streamId !== source.streamId)
    return null
  const { channelId, messageId } = source
  const channels = await liveChannels(owner, run)

  if (!channelId || channels?.length !== 1 || channels[0] !== channelId) return null
  if (!(await onlyForOwner(channelId, conversation, owner))) return null
  if (!(await signedInOwnerPost(owner, channelId, messageId))) return null

  return { sessionId: channelId, $expr: { $eq: ['$signedInPostId', '$messageId'] } }
}

/**
 * The chat, read by nobody else, where the owner sent the Bot this page's link. An address that only
 * a Bot, a file, another page or an outside client brought up opens nothing.
 */
export async function pageSentByOwner(page: ConfluencePage, where: Where): Promise<string | null> {
  const typed = await typedByOwner(where)

  if (!typed) return null
  const rows = await agentMessages()
    .find({
      ...typed,
      userId: where.owner,
      role: 'user',
      'metadata.sender.id': where.owner,
      // Digits only, by `confluencePage`.
      'parts.text': { $regex: page.id },
    })
    .sort({ index: -1 })
    .limit(MAX_MESSAGES)
    .toArray()

  const sent = rows.some(
    (row) =>
      writtenBy(row, where.owner) &&
      row.parts.some((part) => {
        const { type, text } = part as { type?: unknown; text?: unknown }

        return (
          type === 'text' &&
          typeof text === 'string' &&
          (text.match(LINK) ?? []).some((link) => {
            const named = confluencePage(link.replace(/[.,;:!?*_]{1,3}$/u, ''))

            return named !== null && samePage(named, page)
          })
        )
      }),
  )

  return sent ? typed.sessionId : null
}

/** Whether a saved account may read Confluence and nothing more, whenever it was connected. */
export const readsOnly = (granted: readonly string[]) =>
  granted.includes('read:confluence:agent-interface') &&
  granted.every((scope) => confluenceProviders.confluence.scopes.includes(scope))
