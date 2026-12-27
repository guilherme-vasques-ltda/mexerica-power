import { postText } from '@/lib/agent/db/channels'
import { conversationParticipantIds } from '@/lib/agent/db/participants'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { privateChatFilter } from '@/mexerica/one-to-one-chat'
import { carriesCredential, redactReportText } from '@/mexerica/redaction'

/** Only aggregate writing habits leave this module. No excerpts, names or words from another chat. */
export function writingStyle(samples: readonly string[]): string {
  const texts = [...new Set(samples.map((s) => s.trim()))]
    .filter(
      (s) =>
        s.length > 1 &&
        s.length <= 200 &&
        !/[\n@/:]/u.test(s) &&
        !carriesCredential(s) &&
        redactReportText(s) === s,
    )
    .slice(0, 15)

  if (texts.length < 3) return ''

  const lengths = texts.map((s) => Array.from(s).length).sort((a, b) => a - b)
  const typical = lengths[Math.floor(texts.length / 2)]!
  const traits = [
    typical <= 24 ? 'very brief replies' : typical <= 50 ? 'short replies' : 'full sentences',
  ]
  const usual = (pattern: RegExp) =>
    texts.filter((s) => pattern.test(s)).length >= (texts.length * 2) / 3

  if (usual(/^\p{Ll}/u)) traits.push('lowercase openings')
  if (usual(/^\p{Lu}/u)) traits.push('capitalized openings')
  if (usual(/[\p{L}\p{N}\p{M}]$/u)) traits.push('no final punctuation on statements')
  if (usual(/[.。।۔]$/u)) traits.push('a final period on statements')
  if (usual(/\p{Extended_Pictographic}/u)) traits.push('occasional emoji')

  return traits.join(', ')
}

/** Bounded reads in the person's other private Bot chats in this team, only when enabled. */
export async function replyStyle(userId: string, teamId: string, exclude: string) {
  const chats = await agentConversations()
    .find(
      {
        ...privateChatFilter(userId),
        teamId,
        sessionId: { $ne: exclude },
        agentSessionIds: { $size: 1 },
      },
      { projection: { sessionId: 1, userId: 1, participantIds: 1, agentSessionIds: 1 } },
    )
    .sort({ updatedAt: -1 })
    .limit(5)
    .toArray()
  const privateChats = chats.filter((chat) => conversationParticipantIds(chat).length === 1)

  if (!privateChats.length) return ''
  const bots = await agentConversations().distinct('sessionId', {
    sessionId: { $in: privateChats.flatMap((chat) => chat.agentSessionIds ?? []) },
    teamId,
    userId,
    kind: { $ne: 'channel' },
    avatar: { $exists: true },
    archivedAt: { $exists: false },
  })
  const samples = await Promise.all(
    privateChats.map(async (chat) => {
      const [bot] = chat.agentSessionIds ?? []

      if (!bot || !bots.includes(bot)) return []
      const recent = await agentMessages()
        .find(
          { sessionId: chat.sessionId, userId },
          { projection: { parts: 1, metadata: 1, role: 1 } },
        )
        .sort({ index: -1 })
        .limit(10)
        .toArray()

      return recent
        .flatMap(({ metadata: meta, parts }, index) => {
          const before = recent[index + 1]?.metadata?.sender

          if (
            meta?.source !== 'nuphos' ||
            meta.sender?.type !== 'user' ||
            meta.sender.id !== userId ||
            meta.sender.onBehalfOf ||
            meta.sender.removed ||
            meta.cliTokenId ||
            meta.requestId ||
            meta.replyTo ||
            before?.type !== 'agent' ||
            before.id !== bot ||
            parts.length !== 1
          )
            return []

          return [postText(parts)]
        })
        .slice(0, 3)
    }),
  )

  return writingStyle(samples.flat())
}
