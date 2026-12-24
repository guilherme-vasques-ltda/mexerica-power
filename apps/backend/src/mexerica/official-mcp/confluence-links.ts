import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { agentMessages } from '@/lib/agent/db/shared'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { liveChannels } from '@/lib/agent/live-channels'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { signedInOwnerPost } from '@/mexerica/engine/topic-turn'
import { externalLinks, internal, privateAppTask } from '@/mexerica/internal-audience'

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
 * Whether the answer in this conversation reaches only its owner: a private task made in the app, or
 * their own Bot. Where it was made never changes, so undoing an app thread's link opens nothing.
 */
async function onlyForOwner(conversation: AgentConversation, owner: string) {
  const { sessionId, teamId } = conversation

  if (!teamId) return false
  const links = await externalLinks([sessionId])

  return isBot(conversation)
    ? internal(conversation, teamId, links)
    : privateAppTask(conversation, { userId: owner, teamId, sessionId }, links)
}

/** Whether what is said in this chat reaches only its owner: no outside Bot, app thread or webhook. */
async function staysInside(chat: string, bot: string, teamId: string | undefined) {
  const [room, links] = await Promise.all([
    getConversationBySessionId(chat),
    externalLinks([chat, bot]),
  ])

  return (
    room !== null &&
    teamId !== undefined &&
    links.size === 0 &&
    internal(room, teamId, links) &&
    !room.externalBotPrivateRoom &&
    !room.externalBotDirectLink
  )
}

/**
 * The owner's messages this turn may take a link from, proved by the server rather than by how they
 * are labelled: an outside client signed in as the owner writes with the same label. In a task, the
 * message typed in the signed-in app that the live turn answers; in the private chat with the Bot,
 * any such post, while the turn answers one of them.
 */
async function typedByOwner({ sessionId, owner }: Where): Promise<Filter<AgentMessage> | null> {
  const [conversation, run] = await Promise.all([
    getConversationBySessionId(sessionId),
    activeRunForSession(owner, sessionId),
  ])
  const turn = conversation?.claudeCodePreviewContext
  const source = turn?.notebookSource

  if (!source || run?.actorUserId !== owner || run.streamId !== source.streamId) return null
  const { channelId, messageId } = source
  const channels = await liveChannels(owner, run)

  if (!channels || channels.length > 1 || channels[0] !== channelId) return null
  if (!channelId) {
    if (!conversation || turn.ownerRequestId !== messageId) return null

    return (await onlyForOwner(conversation, owner)) ? { sessionId, messageId } : null
  }
  if ((await ownerBotChat(sessionId, owner)) !== channelId) return null
  if (!(await staysInside(channelId, sessionId, conversation?.teamId))) return null
  if (!(await signedInOwnerPost(owner, channelId, messageId))) return null

  return { sessionId: channelId, $expr: { $eq: ['$signedInPostId', '$messageId'] } }
}

/**
 * Whether the owner sent this page's link to the Bot. An address that only a Bot, a file, another
 * page or an outside client brought up opens nothing.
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
