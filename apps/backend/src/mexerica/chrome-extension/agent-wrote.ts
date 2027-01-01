// Whether a turn follows words an Agent wrote with its person's access (MEP-3041). They carry the
// person's name, so `askIsOwners` cannot tell; what only the person may ask for asks here too.
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { SCHEDULED_WORK_SENDER } from '@/lib/agent/message-system-sender'
import { reminders } from '@/lib/agent/reminders'
import { agentWrittenMark } from '@/mexerica/own-request/agent-written'

import type { AskChat, ChromeAsk } from './asker'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

export const writtenByAgent = ({ agentWritten, sender }: MessageMetadata) =>
  agentWritten === true || sender.onBehalfOf !== undefined

async function wroteInChat({ id, from, began }: AskChat, sessionId: string) {
  const [chat, posts] = await Promise.all([
    agentConversations().findOne({ sessionId: id }, { projection: { agentReadIndex: 1 } }),
    agentMessages()
      .find(
        {
          sessionId: id,
          index: { $gte: from },
          'metadata.sender.id': { $ne: sessionId },
          $or: [
            { 'metadata.agentWritten': true },
            { 'metadata.sender.onBehalfOf': { $exists: true } },
          ],
        },
        { projection: { index: 1 } },
      )
      .toArray(),
  ])
  const read = chat?.agentReadIndex?.[sessionId] ?? -1

  return posts.some(({ index }) => began === undefined || index >= began || index <= read)
}

export async function agentWrote(ask: ChromeAsk, sessionId: string): Promise<boolean> {
  if (ask.agentWrote) return true
  const chats = await Promise.all((ask.chats ?? []).map((chat) => wroteInChat(chat, sessionId)))

  return chats.includes(true)
}

/** In any of the last requests, for what may follow any of them. */
export async function agentWroteAny(asks: readonly ChromeAsk[], sessionId: string) {
  return (await Promise.all(asks.map((ask) => agentWrote(ask, sessionId)))).includes(true)
}

/** For what a conversation hands on now. */
export async function agentWroteNow(sessionId: string): Promise<boolean> {
  const conversation = await agentConversations().findOne(
    { sessionId },
    { projection: { mexericaChromeAsks: 1, 'claudeCodePreviewContext.activeTurnKey': 1 } },
  )
  const active = conversation?.claudeCodePreviewContext?.activeTurnKey
  const asks = conversation?.mexericaChromeAsks ?? []

  return agentWroteAny(active ? asks.filter(({ turnKey }) => turnKey === active) : asks, sessionId)
}

/** For what is made now: in the turn of a conversation, or by whoever sends the request. */
export const agentWroteHere = async (callerSessionId?: string): Promise<boolean> =>
  callerSessionId ? agentWroteNow(callerSessionId) : 'agentWritten' in agentWrittenMark()

/** For a message that opens a turn. Other Agents' messages carry the mark of the turn they come from. */
export async function followsAgentWriting(metadata: MessageMetadata): Promise<boolean> {
  if (writtenByAgent(metadata)) return true
  const { askedFrom, sender } = metadata

  if (askedFrom) {
    const from = await agentConversations().findOne(
      { sessionId: askedFrom.sessionId },
      { projection: { mexericaChromeAsks: 1 } },
    )
    const ask = from?.mexericaChromeAsks?.findLast(
      ({ at }) => at.getTime() <= Date.parse(askedFrom.at),
    )

    if (ask && (await agentWrote(ask, askedFrom.sessionId))) return true
  }
  const scheduled = sender.id.startsWith(SCHEDULED_WORK_SENDER)
    ? sender.id.slice(SCHEDULED_WORK_SENDER.length)
    : ''

  return ObjectId.isValid(scheduled)
    ? (await reminders().findOne({ _id: new ObjectId(scheduled) }))?.agentWritten === true
    : false
}

/** On record before the turn's Vault items are looked at: from here on, who asked is not known. */
export async function joinAgentWriting(
  sessionId: string,
  turnKey: string | undefined,
  metadata: MessageMetadata,
): Promise<void> {
  if (!turnKey || !writtenByAgent(metadata)) return
  await agentConversations().updateOne(
    { sessionId, 'mexericaChromeAsks.turnKey': turnKey },
    {
      $set: { 'mexericaChromeAsks.$.agentWrote': true },
      $unset: { 'mexericaChromeAsks.$.people': '' },
    },
  )
}

/** A waiting message keeps who wrote it, whoever sends it into the running turn. */
export const agentWroteWaiting = (
  waiting: { metadata?: unknown; chat?: { message?: { metadata?: unknown } } } | null,
) =>
  [waiting?.metadata, waiting?.chat?.message?.metadata].some((raw) => {
    const metadata = parseMessageMetadata(raw)

    return metadata !== undefined && writtenByAgent(metadata)
  })
