import { setImmediate } from 'node:timers/promises'

import { readsConversation } from '@/lib/agent/db/access'

import { textForViewer } from './file-text'
import { classifySearchMatch, toMessageSearchHit } from './ranking'
import { textHasAnyToken } from './snippet'

import type { ScoredSearchDoc, SearchConvDoc } from './ranking'
import type { MessageSearchDoc, MessageSearchHit, MessageSearchQuery } from './types'
import type { FindCursor, WithId } from 'mongodb'

const FILE_CANDIDATE_BATCH_SIZE = 2

export type SearchCandidate = {
  doc: Pick<ScoredSearchDoc, '_id' | 'score' | 'messageCreatedAt' | 'sessionId' | 'messageId'>
  hit: MessageSearchHit | (() => MessageSearchHit)
}

/** File searches only keep one small group of full texts while preparing results. */
export async function* readCandidateBatches(
  cursor: FindCursor<WithId<MessageSearchDoc>>,
  inFiles?: boolean,
): AsyncGenerator<ScoredSearchDoc[]> {
  if (!inFiles) {
    yield await cursor.toArray()

    return
  }

  let docs: ScoredSearchDoc[] = []

  for await (const doc of cursor.batchSize(FILE_CANDIDATE_BATCH_SIZE)) {
    docs.push(doc)
    if (docs.length < FILE_CANDIDATE_BATCH_SIZE) continue
    yield docs
    docs = []
    await setImmediate()
  }
  if (docs.length) yield docs
}

export function prepareCandidate(
  doc: ScoredSearchDoc,
  conversation: SearchConvDoc | undefined,
  query: MessageSearchQuery,
  tokens: readonly string[],
): SearchCandidate | undefined {
  if (!conversation || !readsConversation(conversation, query.viewerUserId)) return undefined
  const seen = textForViewer(doc, conversation, query)

  if (
    seen.hidden &&
    !textHasAnyToken(
      `${doc.messageText}\n${doc.attachmentNames}\n${seen.doc.attachmentText}`,
      tokens,
    )
  )
    return undefined
  const match = classifySearchMatch(seen.doc, tokens, query.match)

  if (!match) return undefined
  const { _id, score, messageCreatedAt, sessionId, messageId } = doc
  const render = () => toMessageSearchHit({ doc: seen.doc, conv: conversation, match }, tokens)

  return {
    doc: { _id, score, messageCreatedAt, sessionId, messageId },
    hit: query.inFiles ? render() : render,
  }
}

export function searchHit(candidate: SearchCandidate): MessageSearchHit {
  return typeof candidate.hit === 'function' ? candidate.hit() : candidate.hit
}
