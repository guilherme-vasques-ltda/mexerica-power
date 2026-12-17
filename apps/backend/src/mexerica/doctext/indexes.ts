// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { db } from '@/lib/db'

export async function setupDocTextIndexes(): Promise<void> {
  const col = db().collection('mexerica_doc_texts')

  await Promise.all([
    col.createIndex({ teamId: 1, docHash: 1 }, { name: 'mexerica_doc_texts_team_hash' }),
    col.createIndex(
      { teamId: 1, groupId: 1, itemId: 1 },
      { name: 'mexerica_doc_texts_team_group_item' },
    ),
    col.createIndex(
      { teamId: 1, sessionId: 1, createdAt: -1 },
      { name: 'mexerica_doc_texts_team_session' },
    ),
    col.createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: 'mexerica_doc_texts_expires_at' },
    ),
  ])
}
