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
import { onIssueWake } from './sync-wake'

import type { SyncDeps } from './sync-reconcile'
import type { IssueConsent } from './sync-store'
import type { AgentConversation } from '@/lib/agent/db'

export const ISSUE_SYNC_SWEEP_MS = 30_000
const BATCH = 200

/**
 * A Task that carries no issue has something to follow only when it may get one, which takes having
 * started after `creatingSince`.
 */
const following = (creatingSince: Date | null) => [
  {
    $lookup: {
      from: 'agent_resource_links',
      localField: '_id',
      foreignField: 'conversationId',
      pipeline: [{ $match: { 'resource.provider': 'linear' } }, { $limit: 1 }],
      as: 'issueLinks',
    },
  },
  {
    $match: {
      $or: [
        { 'linkedResources.provider': 'linear' },
        { 'issueLinks.0': { $exists: true } },
        ...(creatingSince ? [{ createdAt: { $gt: creatingSince } }] : []),
      ],
    },
  },
]

/** Tasks that could need a ledger and have none, so what is already kept never crowds them out. */
function candidates({ teamId, projectId, userId, at }: IssueConsent, creatingSince: Date | null) {
  const mine = {
    ...trabalhoFilter,
    teamId,
    userId,
    mexericaProjectId: projectId,
    createdAt: { $gt: at },
    archivedAt: { $exists: false },
  }

  return agentConversations()
    .aggregate<AgentConversation>([
      { $match: mine },
      {
        $lookup: {
          from: taskLinks().collectionName,
          localField: 'sessionId',
          foreignField: 'sessionId',
          pipeline: [{ $match: { teamId, projectId } }, { $limit: 1 }],
          as: 'ledger',
        },
      },
      { $match: { ledger: { $size: 0 } } },
      ...following(creatingSince),
      { $limit: BATCH },
      { $unset: ['ledger', 'issueLinks'] },
    ])
    .toArray()
}

/** A ledger for each Task started since its owner agreed that may have something to tell. */
async function discover(consent: IssueConsent) {
  const { teamId, projectId, userId, generation } = consent
  const link = await findIssueLink(teamId, projectId)

  if (!link?.sync.enabled || link.generation !== generation) return
  const { create } = consent
  const creatingSince =
    link.sync.createIssue && create?.allowed
      ? new Date(Math.max(create.at.getTime(), link.createSince?.getTime() ?? 0))
      : null
  const rows = await candidates(consent, creatingSince)

  await loadLinks(rows)
  for (const row of rows) {
    const carried = issueOfRow(row, link.orgId)

    if (!carried && !(creatingSince && row.createdAt > creatingSince)) continue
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

export const MIN_PASS_GAP_MS = 5_000

/** How long a pass asked for by an event waits, so a burst of events makes one. */
export const passDelay = (lastStarted: number, now: number) =>
  Math.max(0, lastStarted + MIN_PASS_GAP_MS - now)

let timer: ReturnType<typeof setInterval> | undefined
let asked: ReturnType<typeof setTimeout> | undefined
let sweeping = false
let again = false
let lastStarted = 0

function sweep() {
  if (sweeping) {
    again = true

    return
  }
  sweeping = true
  lastStarted = Date.now()
  sweepIssueSync()
    .catch((error: unknown) => {
      logError('mexerica.project_issues.sweep_failed', error)
    })
    .finally(() => {
      sweeping = false
      if (!again) return
      again = false
      wakeIssueSync()
    })
}

/** An event only makes the next pass come sooner; the sweep would find the same without it. */
export function wakeIssueSync() {
  if (!timer || asked) return
  asked = setTimeout(
    () => {
      asked = undefined
      sweep()
    },
    passDelay(lastStarted, Date.now()),
  )
  asked.unref()
}

export function startIssueSyncSweeper(enabled = linearEnabled()): void {
  if (timer || !enabled) return
  onIssueWake(wakeIssueSync)
  timer = setInterval(wakeIssueSync, ISSUE_SYNC_SWEEP_MS)
  timer.unref()
}

export function stopIssueSyncSweeper(): void {
  if (timer) clearInterval(timer)
  if (asked) clearTimeout(asked)
  timer = undefined
  asked = undefined
}
