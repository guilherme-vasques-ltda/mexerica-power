// Finds the Tasks to keep up to date and reconciles them. A plain interval: restarts and lost
// events are covered because everything is read again from what is stored.
import { agentConversations } from '@/lib/agent/db'
import { loadLinks } from '@/lib/agent/db/resource-links'
import { logError } from '@/lib/observability'

import { linearEnabled } from '../linear/availability'

import { findIssueLink } from './store'
import { reconcileTask } from './sync-reconcile'
import { ensureTaskLink, issueConsents, taskLinks } from './sync-store'
import { issueOfRow, trabalhoFilter } from './sync-trabalho'

import type { SyncDeps } from './sync-reconcile'
import type { IssueConsent } from './sync-store'

export const ISSUE_SYNC_SWEEP_MS = 30_000
const BATCH = 200

/** A ledger for each Task started since its owner agreed that may have something to tell. */
async function discover({ teamId, projectId, userId, generation, at }: IssueConsent) {
  const link = await findIssueLink(teamId, projectId)

  if (!link?.sync.enabled || link.generation !== generation) return
  const known = await taskLinks().distinct('sessionId', { teamId, projectId })
  const rows = await agentConversations()
    .find({
      ...trabalhoFilter,
      teamId,
      userId,
      mexericaProjectId: projectId,
      createdAt: { $gt: at },
      sessionId: { $nin: known },
      archivedAt: { $exists: false },
    })
    .limit(BATCH)
    .toArray()

  await loadLinks(rows)
  for (const row of rows) {
    const carried = issueOfRow(row, link.orgId)

    if (!carried && !link.sync.createIssue) continue
    await ensureTaskLink({
      teamId,
      projectId,
      sessionId: row.sessionId,
      ownerUserId: userId,
      generation,
      origin: carried ? 'issue' : 'created',
      issueId: carried,
    })
  }
}

export async function sweepIssueSync(deps: SyncDeps = {}, now = new Date()) {
  if (!linearEnabled()) return
  for await (const consent of issueConsents().find({ allowed: true }))
    await discover(consent).catch((error: unknown) => {
      logError('mexerica.project_issues.discover_failed', error)
    })
  const due = await taskLinks()
    .find({ gaveUp: { $ne: true }, nextAttemptAt: { $lte: now } }, { projection: { _id: 1 } })
    .sort({ nextAttemptAt: 1 })
    .limit(BATCH)
    .toArray()

  for (const { _id } of due)
    await reconcileTask(_id, deps, now).catch((error: unknown) => {
      logError('mexerica.project_issues.reconcile_failed', error)
    })
}

let timer: ReturnType<typeof setInterval> | undefined
let sweeping = false
let again = false

function sweep() {
  if (sweeping) {
    again = true

    return
  }
  sweeping = true
  sweepIssueSync()
    .catch((error: unknown) => {
      logError('mexerica.project_issues.sweep_failed', error)
    })
    .finally(() => {
      sweeping = false
      if (!again) return
      again = false
      sweep()
    })
}

/** An event only makes the next pass come sooner; the sweep would find the same without it. */
export function wakeIssueSync() {
  if (timer) sweep()
}

export function startIssueSyncSweeper(enabled = linearEnabled()): void {
  if (timer || !enabled) return
  timer = setInterval(sweep, ISSUE_SYNC_SWEEP_MS)
  timer.unref()
}

export function stopIssueSyncSweeper(): void {
  if (timer) clearInterval(timer)
  timer = undefined
}
