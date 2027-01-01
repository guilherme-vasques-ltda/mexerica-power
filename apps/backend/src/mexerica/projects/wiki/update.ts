// One automatic Wiki run: takes out what left the project, plans and writes what the book does not
// cover yet, then reviews the pages the changes touched, asking the owner's own AI.
import { logError, logEvent } from '@/lib/observability'

import { repoChanges } from './changes'
import { planBook, writeBook } from './creation'
import { projectBrief } from './items'
import { applyOps } from './merge'
import { pruneBook } from './prune'
import { ownerSees, readable, startRun, wikiRunDeps } from './run'
import { RunFailure, SourcesMoved, WikiGone } from './run-errors'
import { sourcesOf } from './schema'
import { DayFull } from './spending'
import { usedToday } from './store'
import { planUpdate } from './update-plan'
import { askUpdate } from './update-request'
import { wikiRuntimeTarget } from './update-runtime'

import type { WikiOp } from './merge'
import type { WikiRun, WikiRunDeps } from './run'
import type { WikiDoc, WikiWait } from './schema'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** How long the work waits for each reason before it is tried again. */
const WAIT_MS = { computer: 5 * MINUTE, queue: 15 * MINUTE, retry: 60 * MINUTE }

type Outcome = { error?: string; wait?: WikiWait }
type RunInput = {
  teamId: string
  projectId: string
  leaseId: string
  startedAt: Date
  /** Runs before this one that failed in a row. */
  failures?: number
}

export async function runWikiUpdate(
  input: RunInput,
  deps: WikiRunDeps = wikiRunDeps,
): Promise<Outcome> {
  const { failures = 0, ...claimed } = input
  const { teamId, projectId } = claimed
  let outcome: Outcome
  let moved = false

  try {
    outcome = await update(input, deps).catch((error: unknown): Outcome => {
      if (error instanceof DayFull) return { wait: 'limit' }
      moved = error instanceof SourcesMoved
      if (moved) return { wait: 'queue' }
      throw error
    })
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
  const patience = error ? 2 ** failures : 1
  // A computer that is off, or sources that moved, say nothing about the failures before.
  const streak = error ? failures + 1 : moved || wait === 'computer' ? failures : 0

  await deps.finish({
    ...claimed,
    now,
    ...(error ? { error } : {}),
    ...(streak ? { failures: streak } : {}),
    ...(wait
      ? {
          wait: {
            why: wait,
            until:
              wait === 'limit'
                ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
                : new Date(now.getTime() + Math.min(DAY, WAIT_MS[wait] * patience)),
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

  if (!wiki || !project || wiki.lease?.id !== leaseId) throw new WikiGone()
  const owner = wiki.auto.userId

  if (!(await ownerSees(deps, project, owner))) throw new RunFailure('owner_unavailable')
  const target = await wikiRuntimeTarget(wiki, teamId, deps)

  if (target.kind === 'failed') throw new RunFailure(target.code)
  if (target.kind === 'defer') return { wait: 'computer' }
  const { perDay } = wiki.auto

  if (wiki.revision > 0 && perDay !== null && usedToday(wiki, deps.now()) >= perDay)
    return { wait: 'limit' }
  const run = startRun({
    deps,
    project,
    owner,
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
  await run.check()
  if (!run.wiki.pages.length)
    throw run.unread ? new RunFailure('repo_unavailable', true) : new RunFailure('outline_empty')
  const more = await review(run)

  if (more) return { wait: 'queue' }

  return run.unread ? { wait: 'retry' } : {}
}

async function prune(run: WikiRun) {
  const alive = await run.deps.living(run.project, sourcesOf(run.wiki))

  if (sourcesOf(run.wiki).every(alive)) return
  await run.save({
    draft: true,
    apply: (current) => {
      const { book, rewrite } = pruneBook(current, alive)

      return { ...book, set: { toWrite: [...new Set([...(current.toWrite ?? []), ...rewrite])] } }
    },
  })
}

/** Asks about the touched pages and closes the version; says whether some stayed for later. */
async function review(run: WikiRun): Promise<boolean> {
  const changes = await repoChanges(run)
  const { brief } = run
  const plan = await planUpdate(run, changes)
  const ops: WikiOp[] = []

  try {
    for (const request of plan.requests) {
      const op = await askUpdate(run, request)

      if (op) ops.push(op)
    }
  } catch (error) {
    // What was answered stays. The covered commits do not move on, so the next run reviews the rest.
    if ((error instanceof DayFull || error instanceof SourcesMoved) && ops.length)
      await run.save({ apply: (current) => applyOps(current, ops, run.deps.now()) })
    throw error
  }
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
        ...(current.brief === undefined ? {} : { brief }),
        ...(run.tokens() ? { tokens: run.tokens() } : {}),
      },
    }),
  })
  const mine = new Set((await run.view()).pages.map((page) => page.id))

  return news.length > 0 || plan.waiting.some((row) => mine.has(row.page))
}
