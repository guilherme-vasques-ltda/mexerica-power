// One automatic Wiki run: takes out what left the project, plans and writes what the book does not
// cover yet, then reviews the pages the changes touched, asking the owner's own AI.
import { logError, logEvent } from '@/lib/observability'

import { canSeeProject } from '../access'

import { repoChanges } from './changes'
import { planBook, writeBook } from './creation'
import { projectBrief } from './items'
import { applyOps } from './merge'
import { pruneBook } from './prune'
import { RunFailure, WikiGone, startRun, wikiRunDeps } from './run'
import { sourcesOf } from './schema'
import { usedToday } from './store'
import { planUpdate } from './update-plan'
import { askUpdate } from './update-request'
import { wikiRuntimeTarget } from './update-runtime'

import type { ProjectDoc } from '../schema'
import type { WikiOp } from './merge'
import type { WikiRun, WikiRunDeps } from './run'
import type { WikiDoc, WikiWait } from './schema'

const MINUTE = 60_000
/** How long the work waits for each reason before it is tried again. */
const WAIT_MS = { computer: 5 * MINUTE, queue: 15 * MINUTE, retry: 60 * MINUTE }

type Outcome = { error?: string; wait?: WikiWait }
type RunInput = { teamId: string; projectId: string; leaseId: string; startedAt: Date }

export async function runWikiUpdate(
  input: RunInput,
  deps: WikiRunDeps = wikiRunDeps,
): Promise<Outcome> {
  const { teamId, projectId } = input
  let outcome: Outcome

  try {
    outcome = await update(input, deps)
  } catch (error) {
    if (error instanceof WikiGone) return {}
    const known = error instanceof RunFailure ? error : new RunFailure('failed', true)

    if (known !== error)
      logError('mexerica.project_wiki.update_error', error, {
        team_id: teamId,
        project_id: projectId,
      })
    logEvent('warn', 'mexerica.project_wiki.update_failed', {
      team_id: teamId,
      project_id: projectId,
      reason: known.code,
    })
    outcome = { error: known.code, ...(known.retry ? { wait: 'retry' } : {}) }
  }
  const now = deps.now()
  const { error, wait } = outcome

  await deps.finish({
    ...input,
    now,
    ...(error ? { error } : {}),
    ...(wait
      ? {
          wait: {
            why: wait,
            until:
              wait === 'limit'
                ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
                : new Date(now.getTime() + WAIT_MS[wait]),
          },
        }
      : {}),
  })

  return outcome
}

async function update(input: RunInput, deps: WikiRunDeps): Promise<Outcome> {
  const { teamId, projectId, leaseId } = input
  const [wiki, project] = await Promise.all([
    deps.getWiki(teamId, projectId),
    deps.projects.get(teamId, projectId),
  ])

  if (!wiki || !project) throw new WikiGone()
  const owner = wiki.auto.userId

  if (!owner || !canSeeProject(project, owner) || !(await deps.member(owner, teamId)))
    throw new RunFailure('owner_unavailable')
  const target = await wikiRuntimeTarget(wiki, teamId, deps)

  if (target.kind === 'failed') throw new RunFailure(target.code)
  if (target.kind === 'defer') return { wait: 'computer' }
  const { perDay } = wiki.auto

  if (wiki.revision > 0 && perDay !== null && usedToday(wiki, deps.now()) >= perDay)
    return { wait: 'limit' }
  const run = startRun({
    deps,
    project,
    wiki,
    leaseId,
    target,
    ...(await readable(deps, project, owner)),
    items: await deps.items(project, owner),
    brief: projectBrief(project),
    reasons: wiki.pending?.reasons ?? [],
    locale: wiki.locale ?? (await deps.language(owner)),
  })

  await prune(run)
  await planBook(run)
  await writeBook(run)
  if (!run.wiki.pages.length)
    throw run.unread ? new RunFailure('repo_unavailable', true) : new RunFailure('outline_empty')
  const more = await review(run)

  if (more) return { wait: 'queue' }

  return run.unread ? { wait: 'retry' } : {}
}

/**
 * The repositories the owner of the update can read, which are the only ones their AI gets, and the
 * ones not everyone on the project can.
 */
async function readable(deps: WikiRunDeps, project: ProjectDoc, owner: string) {
  const rows = await Promise.all(
    project.repos.map(async (repo) => ({
      repo,
      ...(await deps.repoAccess(project.teamId, repo.fullName, owner)),
    })),
  )

  return {
    repos: rows.filter((row) => row.visible).map((row) => row.repo),
    closed: new Set(
      rows.filter((row) => !row.isPublic).map((row) => row.repo.fullName.toLowerCase()),
    ),
    unread: rows.filter((row) => !row.known).length,
  }
}

async function prune(run: WikiRun) {
  const alive = await run.deps.living(run.project, sourcesOf(run.wiki))

  if (sourcesOf(run.wiki).every(alive)) return
  await run.save({
    draft: true,
    apply: (current) => {
      const { book, rewrite } = pruneBook(current, alive, run.project.name)

      return { ...book, set: { toWrite: [...new Set([...(current.toWrite ?? []), ...rewrite])] } }
    },
  })
}

/** Asks about the touched pages and closes the version; says whether some stayed for later. */
async function review(run: WikiRun): Promise<boolean> {
  const changes = await repoChanges(run)
  const plan = await planUpdate(run, changes)
  const ops: WikiOp[] = []

  for (const request of plan.requests) ops.push(await askUpdate(run, request))
  const news = run.items.filter((item) => plan.itemsAt && item.at > plan.itemsAt)
  const now = run.deps.now()

  await run.save({
    apply: (current: WikiDoc) => ({
      ...applyOps(current, ops, now),
      set: {
        heads: {
          ...current.heads,
          ...Object.fromEntries(changes.map((row) => [row.repo, row.head])),
        },
        headEtags: {
          ...current.headEtags,
          ...Object.fromEntries(changes.flatMap((row) => (row.etag ? [[row.repo, row.etag]] : []))),
        },
        waiting: plan.waiting.length ? plan.waiting : undefined,
        toWrite: current.toWrite?.length ? current.toWrite : undefined,
        ...(plan.itemsAt ? { itemsAt: plan.itemsAt } : {}),
        ...(current.brief === undefined ? {} : { brief: run.brief }),
        ...(run.tokens() ? { tokens: run.tokens() } : {}),
      },
    }),
  })
  const mine = new Set((await run.view()).pages.map((page) => page.id))

  return news.length > 0 || plan.waiting.some((row) => mine.has(row.page))
}
