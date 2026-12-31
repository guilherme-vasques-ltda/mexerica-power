// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  deleteSkillObject,
  putSkillObjects,
  skillObjectKeyForName,
  skillPackageEtags,
} from '@/lib/agent/skill-store/service'
import { AppError } from '@/lib/errors'
import { heldForApproval } from '@/mexerica/skill-approval/edits'
import { changeAwaitsApproval, skillChangeWaiting } from '@/mexerica/skill-approval/gate'
import { saveLink, skillLinks, skips } from '@/mexerica/skill-links/store'
import { scanProblemError } from '@/mexerica/skill-validation/problem'
import { sameSkillEtags, skillSnapshotChanged } from '@/mexerica/skill-validation/store-snapshot'

import { fetchRepoArchive } from './install'
import { listSkillOrigins, recordSkillOrigin, skillContentHash } from './origin'
import { parseGithubSource } from './source'
import { originAt, settleApplied } from './update-applied'
import { downloadFor } from './update-download'
import { inspect, sourceGone } from './update-inspect'
import { appliedPut, onlyOurChanges } from './update-retry'
import { compareInstructions, reviewKey } from './update-review'
import { rememberShown } from './update-seen'

import type { GithubSkillUpdate, Inspected, Tracked } from './update-inspect'
import type { SkillMutationContext } from '@/lib/agent/skill-store/service'

export type { GithubSkillUpdate } from './update-inspect'

/** A stale file saved again just before its delete stays, as one saved before the check does. */
function keepIfEdited(err: unknown) {
  if (!(err instanceof AppError && err.code === 'skill_edited')) throw err
}

const WAITING = 'skill_change_waiting'

const problemError = (problem: { code: string }) =>
  problem.code === WAITING ? skillChangeWaiting() : scanProblemError(problem)

/** A check a person asked for: what they may compare, and who is shown the result. */
export type SkillReview = { enabled: boolean; name?: string; userId?: string }

async function prepareReview(
  entry: Inspected,
  review: SkillReview,
  download: typeof fetchRepoArchive,
) {
  const { report } = entry

  if (review.userId && report.edited && (await settleApplied(entry))) return
  if (!review.enabled) return
  report.reviewKey = reviewKey(entry)
  if (review.name === report.name) report.instructions = await compareInstructions(entry, download)
}

/**
 * Downloads each tracked (repo, ref) once, or the commit in `pins` when applying
 * an update the member reviewed, and compares it with what was installed.
 */
async function inspectAll(
  scope: string,
  names: string[] | null,
  download: typeof fetchRepoArchive,
  options: {
    pins?: Record<string, string>
    reviewed?: Record<string, string>
    review?: SkillReview
  } = {},
) {
  const origins = (await listSkillOrigins(scope)).filter((o) => !names || names.includes(o.name))
  const groups = Map.groupBy(origins, (origin) => `${origin.repo}#${origin.ref ?? ''}`)
  const inspected: Inspected[] = []

  for (const group of groups.values()) {
    const tracked: Tracked[] = []

    for (const origin of group) {
      const current = await skillPackageEtags(scope, origin.name)

      if (Object.keys(current).length > 0) tracked.push({ origin, current })
    }
    if (tracked.length === 0) continue
    const fresh = tracked.some(({ origin }) => Object.hasOwn(options.reviewed ?? {}, origin.name))
    const archive = await downloadFor(tracked, options.pins ?? null, download, fresh)

    for (const entry of tracked) {
      const result = archive
        ? await inspect(entry.origin, archive, entry.current)
        : sourceGone(entry)

      if (result.report.status === 'update_available' && !result.report.problem) {
        if (await changeAwaitsApproval(scope, entry.origin.name))
          result.report.problem = {
            code: WAITING,
            message: 'A change to this skill is waiting for approval',
          }
        else if (options.review) await prepareReview(result, options.review, download)
      }
      // A report-only check keeps no file bytes, so each archive is freed before the next download.
      inspected.push(options.pins ? result : { ...result, upstream: null })
    }
  }

  return inspected.sort((a, b) => a.report.name.localeCompare(b.report.name))
}

export async function checkGithubSkillUpdates(
  scope: string,
  download = fetchRepoArchive,
  review: SkillReview = { enabled: false },
): Promise<GithubSkillUpdate[]> {
  const one = review.enabled ? review.name : undefined
  const entries = await inspectAll(scope, one ? [one] : null, download, { review })
  const reports = entries.map((entry) => entry.report)
  const updatable = entries.filter(
    ({ report }) => report.status === 'update_available' && !report.problem,
  )

  if (review.userId)
    await rememberShown(
      scope,
      review.userId,
      Object.fromEntries(
        updatable
          .filter(({ report }) => report.edited)
          .map((entry) => [entry.report.name, reviewKey(entry)]),
      ),
    )
  if (one && review.userId)
    for (const { report, content } of updatable)
      if (report.latestCommit && content)
        await saveLink(scope, one, { offered: { commit: report.latestCommit, content } })
  if (review.enabled && !one && updatable.length > 0) {
    const links = await skillLinks()
      .find(
        { scope, skippedCommit: { $type: 'string' } },
        { projection: { name: 1, skippedCommit: 1, skippedContent: 1 } },
      )
      .toArray()
    const linkOf = new Map(links.map((link) => [link.name, link]))

    for (const { report, content } of updatable) {
      const link = linkOf.get(report.name)

      if (link && report.latestCommit && skips(link, report.latestCommit, content))
        report.skipped = true
    }
  }

  return reports
}

function assertUpdatable(entry: Inspected | undefined, name: string, overwrite: string[]) {
  if (!entry)
    throw new AppError(404, 'skill_not_tracked', 'This skill was not installed from GitHub')
  const { report } = entry

  if (report.status !== 'update_available' || !entry.upstream)
    throw new AppError(409, 'no_update', 'This skill has no update to apply')
  if (report.problem) throw problemError(report.problem)
  if (report.edited && !overwrite.includes(name))
    throw new AppError(
      409,
      'skill_edited',
      'The installed skill was edited; confirm to replace the edits',
    )

  return { ...entry, upstream: entry.upstream }
}

/**
 * Replaces each named skill with its upstream folder: new and changed files in
 * one mutation, then files no longer upstream are removed. Edited skills need
 * their name in `overwriteEdited`.
 */
export async function updateGithubSkills(
  scope: string,
  input: {
    names: string[]
    overwriteEdited: string[]
    commits: Record<string, string>
    reviewed?: Record<string, string>
  },
  context: SkillMutationContext,
  download = fetchRepoArchive,
): Promise<GithubSkillUpdate[]> {
  const inspected = await inspectAll(scope, input.names, download, {
    pins: input.commits,
    reviewed: input.reviewed,
  })
  const mutationOf = (name: string, suffix: string) =>
    context.mutationId && `${context.mutationId}:${name}:${suffix}`
  const chosen = []
  const replayed: GithubSkillUpdate[] = []

  for (const name of input.names) {
    const entry = inspected.find((item) => item.report.name === name)
    const reviewed = Object.hasOwn(input.reviewed ?? {}, name) ? input.reviewed?.[name] : undefined
    const upstream = entry?.upstream
    const written = upstream ? await appliedPut(mutationOf(name, 'put')) : null

    if (entry?.report.problem) throw problemError(entry.report.problem)

    // A retry after this request's write resumes the cleanup and origin, unless the
    // origin already records the update, in which case it reports it as done.
    if (!entry || !upstream || !written) {
      const updatable = assertUpdatable(entry, name, input.overwriteEdited)

      if (reviewed && reviewed !== reviewKey(updatable)) throw skillSnapshotChanged()
      chosen.push(updatable)
    } else if (entry.origin.contentHash === skillContentHash(upstream.files))
      replayed.push(entry.report)
    else if (
      !onlyOurChanges(entry.current, written) &&
      (reviewed || !input.overwriteEdited.includes(name))
    )
      throw new AppError(
        409,
        'skill_edited',
        'The installed skill was edited; confirm to replace the edits',
      )
    else chosen.push({ ...entry, upstream })
  }

  for (const { origin, upstream, report, current } of chosen) {
    await context.confirmAccess?.()
    const now = await skillPackageEtags(scope, origin.name)

    const reviewed = Object.hasOwn(input.reviewed ?? {}, origin.name)

    if (!sameSkillEtags(now, current) && (reviewed || !input.overwriteEdited.includes(origin.name)))
      throw new AppError(
        409,
        'skill_edited',
        'The installed skill changed while updating; check again',
      )
    const writes = [...upstream.files].map(([path, data]) => ({
      key: skillObjectKeyForName(origin.name, path),
      body: Buffer.from(data),
    }))
    const keys = new Set(writes.map((write) => write.key))
    const step = (suffix: string) => ({ ...context, mutationId: mutationOf(origin.name, suffix) })

    // Conditional writes: a file saved since `now` makes the write fail instead of being replaced.
    const removeKeys = Object.keys(now).filter((key) => !keys.has(key))
    const saved = await putSkillObjects(scope, writes, step('put'), {
      expectedEtags: now,
      removeKeys,
    })

    if (heldForApproval(saved)) {
      report.pendingApproval = true
      continue
    }
    const after = await skillPackageEtags(scope, origin.name)

    // A stale file edited since `now` stays, and the next check reports the skill as edited.
    // The delete is conditional too: a save landing after `after` was read is kept, not lost.
    for (const stale of Object.keys(now))
      if (!keys.has(stale) && after[stale] === now[stale])
        await deleteSkillObject(scope, stale, step(`delete:${stale}`), {
          expectedEtag: now[stale],
        }).catch(keepIfEdited)
    // The update's own ETags: an edit saved meanwhile must still read as an edit.
    const etags = Object.fromEntries(saved.map((object) => [object.key, object.etag]))

    await recordSkillOrigin({
      ...originAt(origin, upstream, report.latestCommit, etags),
      installedByUserId: context.actor.userId,
    })
  }

  const reports = [...chosen.map((entry) => entry.report), ...replayed]

  return input.names.flatMap((name) => reports.filter((report) => report.name === name))
}
