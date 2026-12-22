// Original clean-room implementation for Mexerica (MEP-898).
import { db } from '@/lib/db'

import type { AttachmentTextDoc, MessageSearchDoc, SearchBackfillStateDoc } from './types'
import type { Collection } from 'mongodb'

export const MESSAGE_SEARCH_INDEX_COLLECTION = 'mexerica_message_search_index'
export const ATTACHMENT_TEXTS_COLLECTION = 'mexerica_attachment_texts'
export const SEARCH_BACKFILL_STATE_COLLECTION = 'mexerica_search_backfill_state'

export const messageSearchIndex = (): Collection<MessageSearchDoc> =>
  db().collection<MessageSearchDoc>('mexerica_message_search_index')

export const attachmentTexts = (): Collection<AttachmentTextDoc> =>
  db().collection<AttachmentTextDoc>('mexerica_attachment_texts')

export const searchBackfillState = (): Collection<SearchBackfillStateDoc> =>
  db().collection<SearchBackfillStateDoc>('mexerica_search_backfill_state')

export async function setupMessageSearchIndexes(): Promise<void> {
  const index = messageSearchIndex()
  const texts = attachmentTexts()

  await Promise.all([
    index.createIndex(
      { teamId: 1, messageText: 'text', attachmentNames: 'text', attachmentText: 'text' },
      {
        name: 'mexerica_msg_search_team_text',
        default_language: 'none',
        weights: { messageText: 10, attachmentNames: 8, attachmentText: 5 },
        background: true,
      },
    ),
    index.createIndex(
      { teamId: 1, sessionId: 1, messageIndex: -1 },
      { name: 'mexerica_msg_search_session', background: true },
    ),
    index.createIndex(
      { teamId: 1, ownerUserId: 1 },
      { name: 'mexerica_msg_search_owner', background: true },
    ),
    index.createIndex(
      { teamId: 1, 'attachments.groupId': 1 },
      {
        name: 'mexerica_msg_search_attachment_group',
        partialFilterExpression: { 'attachments.groupId': { $exists: true } },
        background: true,
      },
    ),
    texts.createIndex(
      { state: 1, teamId: 1, retryAt: 1 },
      { name: 'mexerica_att_texts_state', background: true },
    ),
    texts.createIndex({ fileId: 1 }, { name: 'mexerica_att_texts_file', background: true }),
    texts.createIndex(
      { teamId: 1, groupId: 1 },
      { name: 'mexerica_att_texts_team_group', background: true },
    ),
    texts.createIndex(
      { teamId: 1, sessionId: 1 },
      {
        name: 'mexerica_att_texts_team_session',
        partialFilterExpression: { sessionId: { $exists: true } },
        background: true,
      },
    ),
  ])
}
