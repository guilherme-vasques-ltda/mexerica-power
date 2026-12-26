// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { countUnreadConversations, getConversationBySessionId } from '@/lib/agent/db'
import { findProposedPlanNumberForConversation } from '@/lib/agent/plans'
import { users } from '@/lib/identity/shared'
import { getTeamMembership } from '@/lib/identity'
import { logError, logEvent } from '@/lib/observability'
import { mayRing } from '@/mexerica/silence/ring'

import { apnsCredentials, sendApns } from './apns'
import { sendFcm, sendFcmBadge, fcmProjectId } from './fcm'
import { pushDeviceStore } from './devices'
import { showingOnCard } from './live-activity-quiet'
import { createTurnNotifier } from './notify'
import { watcherCanRead } from './watchers'

import type { Alert, NotifiableRun } from './notify'
import type { NoticeKind } from '@/mexerica/silence/ring'

let notifier: ReturnType<typeof createTurnNotifier> | null = null

function defaultNotifier() {
  notifier ??= createTurnNotifier({
    credentials: apnsCredentials,
    fcmProject: fcmProjectId,
    sendFcm,
    sendFcmBadge,
    devices: pushDeviceStore,
    send: sendApns,
    conversation: getConversationBySessionId,
    proposedPlanNumber: findProposedPlanNumberForConversation,
    unreadCount: (userId) => countUnreadConversations(userId),
    canRead: (conversation, userId) => watcherCanRead(conversation, userId),
    language: async (userId) =>
      ObjectId.isValid(userId)
        ? ((await users().findOne({ _id: new ObjectId(userId) }, { projection: { language: 1 } }))
            ?.language ?? null)
        : null,
    schedule: (work, delayMs) => {
      setTimeout(work, delayMs).unref()
    },
    now: Date.now,
    onCard: showingOnCard,
    mayRing,
    trial: {
      member: getTeamMembership,
      admitted: () => logEvent('info', 'push.reply_admitted', { eligible: 1 }),
      report: (sample) => logEvent('info', 'push.reply_window', sample),
    },
  })

  return notifier
}

function background(event: string, work: () => Promise<void>): void {
  if (!apnsCredentials() && !fcmProjectId()) return
  void work().catch((error: unknown) => {
    logError(event, error)
  })
}

export function notifyAgentRunEnded(run: NotifiableRun): void {
  background('push.run_ended_failed', () => defaultNotifier().runEnded(run))
}

export function notifyApprovalRequested(run: NotifiableRun): void {
  background('push.approval_failed', () => defaultNotifier().approvalRequested(run))
}

/** Each user's devices, rate limited like any push; see sign-in-request.ts. */
export function notifyNudge(
  userIds: string[],
  push: Alert & { sessionId: string; teamId: string; kind: NoticeKind },
): void {
  for (const userId of userIds)
    background('push.nudge_failed', () => defaultNotifier().nudge(userId, push))
}

export function notifyBadgeChanged(userId: string): void {
  if (apnsCredentials() || fcmProjectId()) defaultNotifier().badgeChanged(userId)
}
