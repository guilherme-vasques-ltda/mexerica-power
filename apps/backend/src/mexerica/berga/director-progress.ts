// A delivery receipt says the Bot accepted a turn. Only a later task report supplies a result.
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'

import { autopilotProposals } from './autopilot-store'

import type { DirectorLogDoc } from './director-store'
import type { Scope } from './proposal-store'

export async function withDirectorProgress(
  scope: Scope,
  entries: DirectorLogDoc[],
  visible: Set<string>,
) {
  const ids = entries.flatMap((entry) =>
    entry.resumedId &&
    entry.items.some((item) => item.reason === 'sent_auto' && visible.has(item.sessionId))
      ? [entry.resumedId]
      : [],
  )

  if (!ids.length) return entries
  const sends = await autopilotProposals()
    .find(
      {
        teamId: scope.teamId,
        userId: scope.userId,
        _id: { $in: ids },
        status: 'sent',
        deliveryMode: 'auto',
      },
      { projection: { sessionId: 1, sentMessageId: 1, sentAt: 1 } },
    )
    .toArray()
  const sessions = sends.map((send) => send.sessionId).filter((id) => visible.has(id))

  if (!sessions.length) return entries
  const reports = await agentConversations()
    .find(
      {
        teamId: scope.teamId,
        userId: scope.userId,
        sessionId: { $in: sessions },
        'taskReport.status': { $in: ['done', 'failed', 'blocked'] },
      },
      { projection: { sessionId: 1, 'taskReport.at': 1, 'taskReport.status': 1 } },
    )
    .toArray()

  if (!reports.length) return entries
  const latest = await agentMessages()
    .aggregate<{ _id: string; messageId: string }>([
      {
        $match: {
          userId: scope.userId,
          sessionId: { $in: reports.map((row) => row.sessionId) },
          role: 'user',
        },
      },
      { $sort: { sessionId: 1, index: -1 } },
      { $group: { _id: '$sessionId', messageId: { $first: '$messageId' } } },
    ])
    .toArray()

  return entries.map((entry) => {
    const sent = sends.find((row) => row._id === entry.resumedId)

    if (!sent?.sentAt || !sent.sentMessageId) return entry
    const report = reports.find((row) => row.sessionId === sent.sessionId)?.taskReport
    const message = latest.find((row) => row._id === sent.sessionId)

    if (!report || report.at <= sent.sentAt || message?.messageId !== sent.sentMessageId)
      return entry

    return {
      ...entry,
      items: entry.items.map((item) => {
        if (item.sessionId !== sent.sessionId || item.reason !== 'sent_auto') return item

        return {
          ...item,
          verdict: report.status === 'done' ? ('finished' as const) : ('needs_you' as const),
        }
      }),
    }
  })
}
