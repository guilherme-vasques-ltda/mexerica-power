import { getConversationBySessionId } from '@/lib/agent/db'
import { agentMessages } from '@/lib/agent/db/shared'
import { liveChannels } from '@/lib/agent/live-channels'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { signedInOwnerPost } from '@/mexerica/engine/topic-turn'
import { oneToOneChat } from '@/mexerica/one-to-one-chat'
import { botAudience } from '@/mexerica/plugins/audience'

import type { AgentMessage } from '@/lib/agent/db/shared'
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
 * says in any chat: it keeps one session for all of them.
 */
async function onlyForOwner(chat: string, bot: string, owner: string, teamId: string | undefined) {
  if (!teamId || (await oneToOneChat(bot, owner)) !== chat) return false
  const [room, audience] = await Promise.all([
    getConversationBySessionId(chat),
    botAudience({ teamId, userId: owner }, bot),
  ])

  return (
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
async function typedByOwner({ sessionId, owner }: Where): Promise<Filter<AgentMessage> | null> {
  const [conversation, run] = await Promise.all([
    getConversationBySessionId(sessionId),
    activeRunForSession(owner, sessionId),
  ])
  const source = conversation?.claudeCodePreviewContext?.notebookSource

  if (!source || run?.actorUserId !== owner || run.streamId !== source.streamId) return null
  const { channelId, messageId } = source
  const channels = await liveChannels(owner, run)

  if (!channelId || channels?.length !== 1 || channels[0] !== channelId) return null
  if (!(await onlyForOwner(channelId, sessionId, owner, conversation?.teamId))) return null
  if (!(await signedInOwnerPost(owner, channelId, messageId))) return null

  return { sessionId: channelId, $expr: { $eq: ['$signedInPostId', '$messageId'] } }
}

/**
 * Whether the owner sent this page's link to the Bot, in a chat only they read. An address that only
 * a Bot, a file, another page or an outside client brought up opens nothing.
 */
export async function pageSentByOwner(page: ConfluencePage, where: Where): Promise<boolean> {
  const typed = await typedByOwner(where)

  if (!typed) return false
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

  return rows.some(
    (row) =>
      writtenBy(row, where.owner) &&
      row.parts.some((part) => {
        const { type, text } = part as { type?: unknown; text?: unknown }

        return (
          type === 'text' &&
          typeof text === 'string' &&
          (text.match(LINK) ?? []).some((link) => {
            const sent = confluencePage(link.replace(/[.,;:!?*_]{1,3}$/u, ''))

            return sent !== null && samePage(sent, page)
          })
        )
      }),
  )
}
