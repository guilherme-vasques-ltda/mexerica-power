// When a project Wiki has work to do: changes mark it due, a single lease per Wiki lets one server
// run it, and a quiet period turns a burst of changes into one update (MEP-2771).
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { logError } from '@/lib/observability'
import { findTeamsForGithubInstallation } from '@/mexerica/bot-dispatch/github-api'

import { mongoProjectStore } from '../store'

import { markWikiDueQuietly } from './mark'
import { branchCommit } from './repo-files'
import { WIKI_LEASE_MS, projectWikis, prepareWikiStore } from './store'
import { runWikiUpdate } from './update'

import type { WikiDoc } from './schema'

export const WIKI_CALM_MS = 15 * 60_000
export const WIKI_MAX_WAIT_MS = 2 * 60 * 60_000
const SWEEP_MS = 60_000
const POLL_MS = 10 * 60_000
/** Wikis one server writes at the same time; a new book can take many minutes. */
const AT_ONCE = 3

/** One due Wiki whose body can start now, claimed with a lease. */
export async function claimDueWiki(now = new Date()) {
  await prepareWikiStore()
  const lease = { id: randomUUID(), until: new Date(now.getTime() + WIKI_LEASE_MS) }

  return projectWikis().findOneAndUpdate(
    {
      'auto.on': true,
      pending: { $exists: true },
      $and: [
        {
          $or: [
            { 'pending.until': { $lte: now } },
            {
              'pending.until': { $exists: false },
              $or: [
                { 'pending.last': { $lte: new Date(now.getTime() - WIKI_CALM_MS) } },
                { 'pending.since': { $lte: new Date(now.getTime() - WIKI_MAX_WAIT_MS) } },
                { 'pending.reasons': 'manual' },
              ],
            },
          ],
        },
        { $or: [{ lease: { $exists: false } }, { 'lease.until': { $lte: now } }] },
      ],
    },
    { $set: { lease, state: 'running', updatedAt: now }, $unset: { error: '' } },
    { sort: { 'pending.since': 1 }, returnDocument: 'after' },
  )
}

export const wikiDueDeps = {
  projects: mongoProjectStore,
  teams: findTeamsForGithubInstallation,
  mark: markWikiDueQuietly,
  branchCommit,
}
export type WikiDueDeps = typeof wikiDueDeps

let running = 0

/** Starts the due Wikis this server still has room for, without waiting for them to end. */
export async function sweepDueWikis(now = new Date(), run = runWikiUpdate): Promise<void> {
  while (config.projectWiki && running < AT_ONCE) {
    running += 1
    const doc = await claimDueWiki(now).catch((error: unknown) => {
      running -= 1
      throw error
    })

    if (!doc) {
      running -= 1

      return
    }
    void run({
      teamId: doc.teamId,
      projectId: doc._id,
      leaseId: doc.lease!.id,
      startedAt: now,
      failures: doc.failures,
    })
      .catch((error: unknown) => {
        logError('mexerica.project_wiki.run_failed', error, {
          team_id: doc.teamId,
          project_id: doc._id,
        })
      })
      .finally(() => {
        running -= 1
      })
  }
}

type PolledWiki = Pick<WikiDoc, '_id' | 'teamId' | 'heads' | 'headEtags' | 'pending'>

/** Checks the project branches with ETags, for pushes a webhook missed. */
export async function pollWikiHeads(
  now = new Date(),
  deps: Pick<WikiDueDeps, 'projects' | 'mark' | 'branchCommit'> = wikiDueDeps,
): Promise<void> {
  if (!config.projectWiki) return
  await prepareWikiStore()
  // Work already waiting is left alone: marking it again would restart its quiet period.
  const wikis = projectWikis()
    .find({ 'auto.on': true, 'pending.reasons': { $ne: 'code' } })
    .project<PolledWiki>({ teamId: 1, heads: 1, headEtags: 1, pending: 1 })

  for await (const wiki of wikis) {
    try {
      const project = await deps.projects.get(wiki.teamId, wiki._id)

      for (const repo of project?.repos ?? []) {
        const found = await deps.branchCommit(
          wiki.teamId,
          repo.fullName,
          repo.branch,
          wiki.headEtags?.[repo.fullName],
        )

        const covered = wiki.heads[repo.fullName]

        // A repository the book never covered is retried by its own run, not by this check.
        if (!found?.sha || !covered || found.sha === covered) continue
        await deps.mark(wiki.teamId, wiki._id, 'code', now)
        break
      }
    } catch (error) {
      logError('mexerica.project_wiki.poll_failed', error, {
        team_id: wiki.teamId,
        project_id: wiki._id,
      })
    }
  }
}

type GithubPayload = {
  ref?: unknown
  action?: unknown
  repository?: { full_name?: unknown } | null
  pull_request?: { merged?: unknown; base?: { ref?: unknown } | null } | null
  installation?: { id?: unknown } | null
}

function githubChange(payload: GithubPayload): { repo: string; branch: string } | null {
  const repo = payload.repository?.full_name

  if (typeof repo !== 'string' || !repo) return null
  if (payload.action === undefined && typeof payload.ref === 'string') {
    const ref = payload.ref

    return ref.startsWith('refs/heads/') ? { repo, branch: ref.slice('refs/heads/'.length) } : null
  }
  if (payload.action === 'closed' && payload.pull_request?.merged === true) {
    const branch = payload.pull_request.base?.ref

    return typeof branch === 'string' && branch ? { repo, branch } : null
  }

  return null
}

/** A push to a project branch or a merged pull request marks that project's Wiki due. */
export async function noteGithubWikiEvent(
  event: string,
  payload: GithubPayload,
  deps: Pick<WikiDueDeps, 'projects' | 'teams' | 'mark'> = wikiDueDeps,
  now?: Date,
): Promise<void> {
  if (!config.projectWiki) return
  if (event !== 'push' && event !== 'pull_request') return
  const change = githubChange(payload)

  if (!change) return
  const installation = payload.installation?.id

  if (typeof installation !== 'number') return
  try {
    for (const teamId of await deps.teams(installation)) {
      for (const project of await deps.projects.list(teamId)) {
        const matched = project.repos.some(
          (repo) =>
            repo.fullName.toLowerCase() === change.repo.toLowerCase() &&
            repo.branch === change.branch,
        )

        if (matched) await deps.mark(teamId, project._id, 'code', now)
      }
    }
  } catch (error) {
    logError('mexerica.project_wiki.github_event_failed', error, { github_event: event })
  }
}

let sweepTimer: ReturnType<typeof setInterval> | undefined
let pollTimer: ReturnType<typeof setInterval> | undefined

export function startProjectWikiJobs(): void {
  if (!config.projectWiki) return
  sweepTimer ??= setInterval(() => {
    sweepDueWikis().catch((error: unknown) => {
      logError('mexerica.project_wiki.sweep_failed', error)
    })
  }, SWEEP_MS)
  sweepTimer.unref()
  pollTimer ??= setInterval(() => {
    pollWikiHeads().catch((error: unknown) => {
      logError('mexerica.project_wiki.poll_heads_failed', error)
    })
  }, POLL_MS)
  pollTimer.unref()
}

export function stopProjectWikiJobs(): void {
  if (sweepTimer) clearInterval(sweepTimer)
  if (pollTimer) clearInterval(pollTimer)
  sweepTimer = undefined
  pollTimer = undefined
}
