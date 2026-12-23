// The actions on record, as the history lists them.
import { olderThan } from '../berga/action-history-sources'

import { aloneActions } from './store'

import type { AloneAction } from './store'
import type { Source } from '../berga/action-history-sources'

/** What a Bot or Berga changed inside the app, each with its own undo while nothing changed after. */
export const changes: Source = async ({ teamId, userId }, { since, before, botId, limit }) => {
  const rows = await aloneActions()
    .aggregate<AloneAction & { key: string }>([
      {
        $match: {
          teamId,
          userId,
          state: { $in: ['done', 'undone'] },
          at: { $gte: since },
          purgeAt: { $gt: new Date() },
          ...(botId ? { botId } : {}),
        },
      },
      { $set: { key: { $concat: ['change:', '$_id'] } } },
      { $unset: ['before', 'after'] },
      ...olderThan(before),
      { $sort: { at: -1, key: -1 } },
      { $limit: limit },
    ])
    .toArray()

  return rows.map((row) => ({
    id: row.key,
    at: row.at,
    kind: 'change',
    ...(row.botId ? { botId: row.botId } : {}),
    title: row.title,
    outcome: row.state === 'undone' ? 'undone' : 'done',
    approval: row.alone ? 'rule' : 'person',
    subject: row.kind,
    ...(row.changes ? { changes: row.changes } : {}),
    ...(row.state === 'done' ? { undoId: row._id } : {}),
    sessionId: row.sessionId,
  }))
}
