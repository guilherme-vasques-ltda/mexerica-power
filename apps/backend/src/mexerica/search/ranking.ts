// Original clean-room implementation for Mexerica (MEP-898).
import { isBot } from '@/lib/agent/db/access'

import { fileKind } from './file-reader'
import { bestPage, buildSafeSnippet, textHasAnyToken } from './snippet'

import type {
  MessageSearchAttachmentEntry,
  MessageSearchDoc,
  MessageSearchHit,
  MessageSearchMatchFilter,
} from './types'
import type { AgentConversation } from '@/lib/agent/db/shared'

const RRF_K = 60

export type SearchConvDoc = Pick<
  AgentConversation,
  | 'sessionId'
  | 'userId'
  | 'teamId'
  | 'generalAccess'
  | 'participantIds'
  | 'kind'
  | 'avatar'
  | 'external'
  | 'title'
  | 'firstMessage'
  | 'agentRuntime'
  | 'runtimeId'
>

export type ScoredSearchDoc = MessageSearchDoc & { score?: number }

export type MatchClassification = {
  matchSource: 'message' | 'attachment'
  attachment?: MessageSearchAttachmentEntry
  snippetSourceText: string
}

export type ClassifiedSearchCandidate = {
  doc: ScoredSearchDoc
  conv: SearchConvDoc
  match: MatchClassification
}

function findMatchingAttachment(
  doc: MessageSearchDoc,
  tokens: readonly string[],
): MessageSearchAttachmentEntry | undefined {
  for (const entry of doc.attachments) {
    if (
      textHasAnyToken(entry.fileName, tokens) ||
      (entry.extractedText && textHasAnyToken(entry.extractedText, tokens))
    ) {
      return entry
    }
  }

  return doc.attachments[0]
}

function attachmentClassification(
  attachment: MessageSearchAttachmentEntry,
  tokens: readonly string[],
): MatchClassification {
  const snippetSourceText =
    attachment.extractedText && textHasAnyToken(attachment.extractedText, tokens)
      ? attachment.extractedText
      : attachment.fileName

  return { matchSource: 'attachment', attachment, snippetSourceText }
}

export function classifySearchMatch(
  doc: MessageSearchDoc,
  tokens: readonly string[],
  filter: MessageSearchMatchFilter,
): MatchClassification | null {
  const messageMatches = textHasAnyToken(doc.messageText, tokens)
  const attachmentMatches =
    doc.attachments.length > 0 &&
    (textHasAnyToken(doc.attachmentNames, tokens) || textHasAnyToken(doc.attachmentText, tokens))

  if (filter === 'message') {
    return messageMatches ? { matchSource: 'message', snippetSourceText: doc.messageText } : null
  }

  if (filter === 'attachment') {
    if (!attachmentMatches) return null
    const attachment = findMatchingAttachment(doc, tokens)

    return attachment ? attachmentClassification(attachment, tokens) : null
  }

  if (messageMatches) return { matchSource: 'message', snippetSourceText: doc.messageText }
  if (attachmentMatches) {
    const attachment = findMatchingAttachment(doc, tokens)

    if (attachment) return attachmentClassification(attachment, tokens)
  }
  if (doc.messageText) return { matchSource: 'message', snippetSourceText: doc.messageText }
  const fallback = doc.attachments[0]

  if (!fallback) return null

  return {
    matchSource: 'attachment',
    attachment: fallback,
    snippetSourceText: fallback.extractedText || fallback.fileName,
  }
}

export function rankCandidatesByRrf<
  T extends { doc: Pick<ScoredSearchDoc, '_id' | 'score' | 'messageCreatedAt'> },
>(candidates: T[]): T[] {
  if (candidates.length <= 1) return candidates

  const byRelevance = [...candidates].sort(
    (a, b) =>
      (b.doc.score ?? 0) - (a.doc.score ?? 0) ||
      b.doc.messageCreatedAt.getTime() - a.doc.messageCreatedAt.getTime(),
  )
  const byRecency = [...candidates].sort(
    (a, b) =>
      b.doc.messageCreatedAt.getTime() - a.doc.messageCreatedAt.getTime() ||
      b.doc._id.localeCompare(a.doc._id),
  )
  const relRank = new Map(byRelevance.map((item, idx) => [item.doc._id, idx]))
  const recRank = new Map(byRecency.map((item, idx) => [item.doc._id, idx]))

  return [...candidates].sort((a, b) => {
    const rrfA =
      1 / (RRF_K + (relRank.get(a.doc._id) ?? 0)) + 1 / (RRF_K + (recRank.get(a.doc._id) ?? 0))
    const rrfB =
      1 / (RRF_K + (relRank.get(b.doc._id) ?? 0)) + 1 / (RRF_K + (recRank.get(b.doc._id) ?? 0))

    return (
      rrfB - rrfA ||
      b.doc.messageCreatedAt.getTime() - a.doc.messageCreatedAt.getTime() ||
      b.doc._id.localeCompare(a.doc._id)
    )
  })
}

/** A file of a .zip as it is stored: its name in the first line, its text in the others. */
function zippedFile(stored: string, tokens: readonly string[]) {
  const [name = '', ...lines] = stored.split('\n')
  const text = lines.join('\n')

  return { name, text: textHasAnyToken(text, tokens) ? text : name }
}

export function toMessageSearchHit(
  candidate: ClassifiedSearchCandidate,
  tokens: readonly string[],
): MessageSearchHit {
  const { doc, conv, match } = candidate
  // Words found inside a file are shown from the page, or the file of a .zip, that has most of them.
  const inside =
    match.attachment?.extractedText && match.snippetSourceText === match.attachment.extractedText
      ? bestPage(match.snippetSourceText, tokens)
      : null
  const zipped =
    inside && fileKind(match.attachment?.fileName ?? '', match.attachment?.mimeType) === 'zip'
      ? zippedFile(inside.text, tokens)
      : null
  const { snippet, matchRanges } = buildSafeSnippet(
    zipped?.text ?? inside?.text ?? match.snippetSourceText,
    tokens,
  )

  return {
    sessionId: doc.sessionId,
    conversationTitle: conv.title || conv.firstMessage || '',
    conversationKind: conv.kind === 'channel' ? 'channel' : 'agent',
    ...(conv.agentRuntime ? { agentRuntime: conv.agentRuntime } : {}),
    ...(conv.runtimeId ? { runtimeId: conv.runtimeId } : {}),
    isBot: isBot(conv),
    messageId: doc.messageId,
    messageIndex: doc.messageIndex,
    role: doc.role,
    ...(doc.senderName ? { senderName: doc.senderName } : {}),
    createdAt: doc.messageCreatedAt.toISOString(),
    matchSource: match.matchSource,
    ...(match.matchSource === 'attachment' && match.attachment
      ? {
          attachment: {
            fileName: match.attachment.fileName,
            ...(match.attachment.groupId ? { groupId: match.attachment.groupId } : {}),
            ...(match.attachment.fileId ? { fileId: match.attachment.fileId } : {}),
            ...(match.attachment.mimeType ? { mimeType: match.attachment.mimeType } : {}),
            ...(inside && !zipped && match.attachment.missingPages?.length
              ? { missingPages: match.attachment.missingPages }
              : {}),
            ...(zipped ? { inside: zipped.name } : inside ? { page: inside.page } : {}),
          },
        }
      : {}),
    snippet,
    matchRanges,
  }
}
