// A conversation as a file a person reads anywhere (MEP-2720): who wrote, when, the words and the
// names of the files. Steps, thinking, notices written for the Agent and quoted posts stay out.
import { conversationOwnerName } from '../../components/agent/panel/conversationMeta.ts'
import {
  DECISION_NOTICE,
  parseDecisionNotice,
} from '../../components/agent/panel/decisionNotice.ts'
import { parseMessageMetadata, senderLabel } from '../../components/agent/panel/messageMetadata.ts'
import { textOf } from '../../components/channels/channelReply.ts'
import { speaksInChannel, isChannelRecord } from '../../components/channels/channelSpeakers.ts'
import { channelFiles } from '../../components/channels/postFiles.ts'
import { t } from '../../i18n/index.ts'
import { splitPastedText } from '../../lib/pastedText.ts'
import { clockLabel } from '../clock-format/preference.ts'
import { readableRefText } from '../entity-refs/text.ts'

import type { AgentConversationDetail, AgentPersistedMessage } from '../../api/agent-types'

/** The names of the files an Agent sent, by the message that shows them. */
export type SentFiles = ReadonlyMap<string, readonly string[]>

type Entry = { author?: string; text: string }

const when = (value: string | number | undefined) => {
  const at = new Date(value ?? NaN)

  return Number.isNaN(at.getTime())
    ? ''
    : clockLabel(at, { day: 'numeric', month: 'short', year: 'numeric' })
}

const words = (message: AgentPersistedMessage) =>
  splitPastedText(readableRefText(textOf(message)))
    .map((segment) => segment.text.trim())
    .filter(Boolean)
    .join('\n\n')

function namesOf(message: AgentPersistedMessage, sent: SentFiles): string[] {
  const { uploads } = channelFiles(message)
  const attached = message.parts.flatMap((part) => {
    const { type, fileName, path } = (part ?? {}) as Record<string, unknown>

    if (type === 'image' && typeof fileName === 'string') return [fileName]

    // The name alone: the folder is about the sender's computer, not the conversation.
    return type === 'local-file' && typeof path === 'string'
      ? [path.split(/[\\/]/).findLast(Boolean) ?? '']
      : []
  })

  return [
    ...attached,
    ...uploads.flatMap((upload) => upload.files.map((file) => file.fileName)),
    ...(sent.get(message.id) ?? []),
  ].filter(Boolean)
}

/** A post of a chat: what a person or an Agent wrote, or a line the chat itself recorded. */
function postEntry(message: AgentPersistedMessage): Entry | null {
  const sender = parseMessageMetadata(message.metadata)?.sender

  if (!sender) return null
  if (isChannelRecord(sender)) return { text: words(message) }

  return speaksInChannel(sender) ? { author: senderLabel(sender), text: words(message) } : null
}

/** A message of an Agent's own conversation. */
function taskEntry(detail: AgentConversationDetail, message: AgentPersistedMessage): Entry | null {
  if (message.role === 'assistant')
    return { author: detail.avatar ? detail.title : t('Agent'), text: words(message) }
  if (message.turnKind === 'plan-approval') return null
  const metadata = parseMessageMetadata(message.metadata)

  if (metadata?.source !== 'agent.resource')
    return {
      author: metadata ? senderLabel(metadata.sender) : conversationOwnerName(detail),
      text: words(message),
    }
  // Written for the Agent, except that it carries what a person answered.
  const answered =
    metadata.sender.id === DECISION_NOTICE ? parseDecisionNotice(textOf(message)) : null

  return (
    answered && {
      author: answered.answeredBy,
      text: answered.answers.map(({ question, answer }) => `${question}\n→ ${answer}`).join('\n\n'),
    }
  )
}

export function conversationText(
  detail: AgentConversationDetail,
  messages: readonly AgentPersistedMessage[],
  sent: SentFiles,
  now = Date.now(),
): string {
  const blocks = messages.flatMap((message) => {
    const entry = detail.kind === 'channel' ? postEntry(message) : taskEntry(detail, message)

    if (!entry) return []
    const files = namesOf(message, sent)

    if (!entry.text && !files.length) return []
    const at = when(parseMessageMetadata(message.metadata)?.sentAt ?? message.createdAt)

    return [
      [
        [entry.author, at].filter(Boolean).join(' · '),
        entry.text,
        files.length ? `${t('Attachments')}: ${files.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    ]
  })

  return `${[detail.title, t('Saved from Mexerica on {date}', { date: when(now) })].filter(Boolean).join('\n')}\n\n${blocks.join('\n\n---\n\n')}\n`
}
