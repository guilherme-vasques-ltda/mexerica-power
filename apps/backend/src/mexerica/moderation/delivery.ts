import { ObjectId } from 'mongodb'

import { supportReports } from '../support-tickets/store'

import type { SupportReport } from '../support-tickets/store'
import type { ModerationTarget } from './targets'

const title = (target: ModerationTarget) =>
  target.kind === 'message'
    ? target.bot
      ? 'Bot response'
      : 'Message'
    : target.kind === 'member'
      ? 'Member'
      : 'Published page'

export async function acceptModerationReport(
  input: {
    userId: string
    teamId: string
    target: ModerationTarget
    reason: string
    excerpt?: string
  },
  now: Date,
) {
  const { userId, teamId, target, reason, excerpt } = input
  const report: SupportReport = {
    _id: new ObjectId(),
    userId,
    teamId,
    sessionId: target.kind === 'message' ? target.conversationId : '',
    origin: 'moderation',
    kind: 'bug',
    title: `Moderation: ${title(target)}`,
    description: excerpt ? `Reason: ${reason}\n\nReported text: ${excerpt}` : `Reason: ${reason}`,
    moderationTarget: target,
    status: 'new',
    createdAt: now,
    expiresAt: now,
    sentAt: now,
  }

  await supportReports().insertOne(report)

  return report
}
