// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Finds the deleted teams past their 30 days and the due account deletions, and erases what the
// inherited code keeps for them (MEP-183). On by default: MEXERICA_ORIGIN_ERASURE=false turns it
// off, and MEXERICA_ORIGIN_ERASURE_APPLY=false makes a run only count what it would erase.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { teams } from '@/lib/identity/shared'
import { logError, logEvent } from '@/lib/observability'

import { endSetAside } from '../../credential-ends'
import { TEAM_RETENTION_MS } from '../retention'

import { accountIdentity, accountPersonal, accountVault } from './account-domains'
import { FULL_ACCOUNT_DOMAINS, stillPending } from './account-full'
import { accountTeams, deletionRequests } from './account-teams'
import { COPIES_VERSION } from './anonymize'
import { accountOAuthPending, mexericaData, teamOAuthPending } from './before-parent'
import { pendingCollections } from './catalog'
import { runJob } from './executor'
import { journalDomain } from './journal'
import { teamBoxes, teamRuntimes } from './machines'
import { accountParent, teamParent } from './parents'
import { countPendingRows } from './pending-rows'
import { pauseLeftBoxes } from './leaving-boxes'
import { finishRemovedUse } from './removed-use'
import { BLOCKED, ensureJob, jobId, jobs } from './store'
import { teamBindings } from './team-bindings'
import { teamChats } from './team-chats'
import { teamContent, teamIdentity, teamPush } from './team-domains'
import { tracesDomain } from './traces'

import type { Domain, Kind, Plan, Target } from './types'

const BATCH = 20

export const ORIGIN_DOMAINS: Domain[] = [
  teamIdentity,
  teamRuntimes,
  teamBoxes,
  teamPush,
  teamContent,
  teamOAuthPending,
  teamBindings,
  teamChats,
  tracesDomain('team'),
  journalDomain('team'),
  mexericaData('team'),
  // A transfer it waits for needs the owner still able to sign in.
  accountTeams,
  accountIdentity,
  accountPersonal,
  accountVault,
  accountOAuthPending,
  tracesDomain('account'),
  journalDomain('account'),
  mexericaData('account'),
]

/** The domains of this server: all a deleted account keeps only when it asks for that. */
export function originDomains(settings = config.mexericaAccountErasure) {
  return settings.mode === 'erase' ? [...ORIGIN_DOMAINS, ...FULL_ACCOUNT_DOMAINS] : ORIGIN_DOMAINS
}

const waitsFor = (kind: Kind, domains: Domain[]) =>
  kind === 'account' && FULL_ACCOUNT_DOMAINS.every((domain) => domains.includes(domain))
    ? stillPending(pendingCollections(kind))
    : pendingCollections(kind)

export const planFor = (
  kind: Kind,
  domains = originDomains(),
  pending: (kind: Kind) => string[] = (each) => waitsFor(each, domains),
): Plan => ({
  domains: domains.filter((domain) => domain.kind === kind),
  parent: kind === 'team' ? teamParent : accountParent,
  pending: pending(kind),
})

/** Who is due: each with the generation that makes its job. */
async function due(now: Date) {
  const found: { kind: Kind; id: string; generation: Date }[] = []
  const deleted = await teams()
    .find(
      { deletedAt: { $lte: new Date(now.getTime() - TEAM_RETENTION_MS) } },
      { projection: { deletedAt: 1 } },
    )
    .toArray()

  for (const team of deleted)
    found.push({ kind: 'team', id: team._id.toHexString(), generation: team.deletedAt! })
  const requests = await deletionRequests()
    .find({
      dueAt: { $lte: now },
      $or: [
        { requestedAt: { $lte: new Date(now.getTime() - TEAM_RETENTION_MS) } },
        { immediate: true },
      ],
      status: { $ne: 'completed' },
    })
    .toArray()

  for (const request of requests)
    if (ObjectId.isValid(request._id))
      found.push({ kind: 'account', id: request._id, generation: request.requestedAt })

  return found
}

/**
 * Counts what each domain would erase for each due team and account, and writes nothing.
 * `pending` counts the rows no domain erases yet.
 */
export async function dryRunOriginErasure(now = new Date(), domains = originDomains()) {
  const report: {
    job: string
    counts: Record<string, Record<string, number>>
    pending: Record<string, number>
  }[] = []

  for (const { kind, id, generation } of await due(now)) {
    const target: Target = {
      kind,
      id,
      oid: new ObjectId(id),
      jobId: jobId(kind, id, generation),
      now,
    }
    const counts: Record<string, Record<string, number>> = {}

    for (const domain of planFor(kind, domains).domains)
      counts[domain.name] = (await domain.discover(target)).counts
    report.push({ job: target.jobId, counts, pending: await countPendingRows(target) })
  }

  return report
}

/** A receipt from before a domain existed is not final: the job runs again for it. */
async function reopen(domains: Domain[]) {
  for (const kind of ['team', 'account'] as const)
    await jobs().updateMany(
      {
        kind,
        state: 'done',
        covered: { $not: { $all: planFor(kind, domains).domains.map((domain) => domain.name) } },
      },
      { $set: { state: 'discover', parentsDone: true } },
    )
}

export async function eraseOriginData(
  now = new Date(),
  domains = originDomains(),
  pending?: (kind: Kind) => string[],
) {
  const result = { done: 0, held: 0, superseded: 0 }

  for (const { kind, id, generation } of await due(now)) await ensureJob(kind, id, generation, now)
  await reopen(domains)
  const ready = await jobs()
    .find({
      state: { $nin: ['done', 'superseded'] },
      $or: [
        { hold: { $exists: false } },
        { 'hold.until': { $lte: now } },
        // A disabled account waiting for its teams or a provider is anonymized without waiting.
        {
          kind: 'account',
          state: { $in: BLOCKED },
          'anonymized.copiesVersion': { $ne: COPIES_VERSION },
        },
      ],
    })
    .sort({ updatedAt: 1 })
    .limit(BATCH)
    .toArray()

  for (const job of ready) {
    const outcome = await runJob(job._id, planFor(job.kind, domains, pending), now).catch(
      (error: unknown) => {
        logError('mexerica.origin_erasure.job_failed', error)

        return { state: 'held' as const }
      },
    )

    if (outcome.state === 'done') result.done++
    else if (outcome.state === 'superseded') result.superseded++
    else result.held++
  }

  return result
}

/** What erasing all of each due account would take, by eraser. Reads only. */
export async function countFullAccounts(now = new Date()) {
  const report: { job: string; counts: Record<string, Record<string, number>> }[] = []

  for (const { kind, id, generation } of await due(now)) {
    if (kind !== 'account') continue
    const job = jobId(kind, id, generation)
    const target: Target = { kind, id, oid: new ObjectId(id), jobId: job, now }
    const counts: Record<string, Record<string, number>> = {}

    for (const domain of FULL_ACCOUNT_DOMAINS)
      counts[domain.name] = (await domain.discover(target)).counts

    report.push({ job, counts })
  }

  return report
}

/** Only a log: a count that fails never keeps the erasure from running. */
export async function logFullAccounts(now: Date, count = countFullAccounts) {
  if (config.mexericaAccountErasure.mode !== 'count') return
  await count(now).then(
    (due) => {
      logEvent('info', 'mexerica.account_full.dry_run', { due })
    },
    (error: unknown) => {
      logError('mexerica.account_full.dry_run_failed', error)
    },
  )
}

/** One pass, as the flags say: nothing, counts only, or the erasure. */
export async function originErasurePass(now = new Date()) {
  const { enabled, apply } = config.mexericaOriginErasure

  await finishRemovedUse().catch((error: unknown) => {
    logError('gestao.removal.cleanup_failed', error)
  })
  await pauseLeftBoxes().catch((error: unknown) => {
    logError('mexerica.leaving_box.pause_failed', error)
  })
  await endSetAside().catch((error: unknown) => {
    logError('personal_credential.end_failed', error)
  })
  if (!enabled) return
  try {
    await logFullAccounts(now)
    if (!apply) {
      logEvent('info', 'mexerica.origin_erasure.dry_run', { due: await dryRunOriginErasure(now) })

      return
    }
    const result = await eraseOriginData(now)

    if (result.done || result.held || result.superseded)
      logEvent('info', 'mexerica.origin_erasure.swept', result)
  } catch (error) {
    logError('mexerica.origin_erasure.failed', error)
  }
}
