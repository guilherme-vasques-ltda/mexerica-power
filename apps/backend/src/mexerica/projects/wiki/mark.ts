// Marks a project Wiki as having work to do. Apart from what runs it, since notes, decisions and
// conversations all come through here (MEP-2771).
import { config } from '@/config'
import { logError } from '@/lib/observability'

import { WIKI_LIMITS } from './schema'
import { prepareWikiStore, projectWikis } from './store'

import type { WikiReason } from './schema'

/**
 * Adds a reason to a Wiki's pending work. Someone asking for it now ends any wait, and is the only
 * way on for a first writing that stopped after failing.
 */
export async function markWikiDue(
  teamId: string,
  projectId: string,
  reason: WikiReason,
  now = new Date(),
) {
  if (!config.projectWiki) return
  await prepareWikiStore()
  const manual = reason === 'manual'
  const stopped = { revision: 0, failures: { $gte: WIKI_LIMITS.firstTries } }
  const wiki = { _id: projectId, teamId, 'auto.on': true, ...(manual ? {} : { $nor: [stopped] }) }

  await projectWikis().updateOne(wiki, [
    {
      $set: {
        pending: {
          $mergeObjects: [
            { since: now },
            '$pending',
            {
              last: now,
              reasons: {
                $setUnion: [{ $ifNull: ['$pending.reasons', []] }, { $literal: [reason] }],
              },
            },
          ],
        },
        updatedAt: now,
      },
    },
    ...(manual
      ? [
          { $set: { state: { $cond: [{ $eq: ['$state', 'failed'] }, 'idle', '$state'] } } },
          { $unset: ['pending.until', 'pending.why', 'error', 'failures'] },
        ]
      : []),
  ])
}

export async function markWikiDueQuietly(
  teamId: string,
  projectId: string,
  reason: WikiReason,
  now?: Date,
) {
  try {
    await markWikiDue(teamId, projectId, reason, now)
  } catch (error) {
    logError('mexerica.project_wiki.mark_due_failed', error, {
      team_id: teamId,
      project_id: projectId,
    })
  }
}
