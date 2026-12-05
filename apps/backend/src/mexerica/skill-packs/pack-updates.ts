// Updating and removing a skill pack's skills: the update list is a review the
// person confirms, and only skills the pack installed can be updated or removed.
import { AppError } from '@/lib/errors'

import { executablesAmong } from './executables'
import { defaultSkillPackDeps, packDownload, packOrigins, reviewAgain } from './packs'
import { withSkillLocks, writeAsPack } from './pack-writes'
import { reviewedCommits } from './reviews'
import { packRepo, skillPackSource } from './sources'

import type { Archive, SkillPackDeps, SkillPackUpdate } from './packs'
import type { SkillPackSource } from './sources'
import type { SkillMutationContext } from '@/lib/agent/skill-store/service'

export async function checkSkillPackUpdates(
  scope: string,
  id: string,
  userId: string,
  deps = defaultSkillPackDeps,
): Promise<{ updates: SkillPackUpdate[]; reviewId: string }> {
  const pack = skillPackSource(id, deps.sources)
  const origins = await packOrigins(scope, pack, deps)
  const own = new Set(origins.map((origin) => origin.name))
  const pending = new Set(origins.filter((o) => o.pending).map((o) => o.name))
  const archives = new Map<string, Archive>()
  const reports = await deps.checkUpdates(
    scope,
    packDownload(pack, deps, (archive) => archives.set(archive.commitSha, archive), 'head'),
  )

  const updates = reports
    .filter((report) => own.has(report.name) && report.repo === packRepo(pack) && !report.ref)
    .map((report) => {
      const archive = report.latestCommit ? archives.get(report.latestCommit) : undefined
      const touched = [...report.changes.added, ...report.changes.changed]

      return {
        ...report,
        // A write the pack left half way changed the files, not the person: the update repairs it.
        edited: report.edited && !pending.has(report.name),
        executables: archive ? executablesAmong(archive.files, report.path, touched) : [],
      }
    })
  const reviewId = await deps.reviews.issue({
    userId,
    scope,
    packId: pack.id,
    kind: 'update',
    commits: Object.fromEntries(
      updates.flatMap((u) =>
        u.status === 'update_available' && !u.problem && u.latestCommit
          ? [[u.name, u.latestCommit]]
          : [],
      ),
    ),
  })

  return { updates, reviewId }
}

/** Names that are not skills this pack installed in `scope` are refused. */
async function assertPackSkills(
  scope: string,
  pack: SkillPackSource,
  names: string[],
  deps: SkillPackDeps,
) {
  const origins = await packOrigins(scope, pack, deps)
  const stranger = names.find((name) => !origins.some((origin) => origin.name === name))

  if (stranger)
    throw new AppError(
      404,
      'skill_not_in_pack',
      `${stranger} was not installed from this skill pack`,
    )
}

export async function updateSkillPack(
  scope: string,
  id: string,
  input: {
    names: string[]
    overwriteEdited: string[]
    commits: Record<string, string>
    reviewId: string
  },
  context: SkillMutationContext,
  deps = defaultSkillPackDeps,
) {
  const pack = skillPackSource(id, deps.sources)
  const expected = {
    userId: context.actor.userId,
    scope,
    packId: pack.id,
    kind: 'update' as const,
  }
  const reviewed = await reviewedCommits(deps.reviews, input.reviewId, expected, input.names)

  if (input.names.some((name) => reviewed[name] !== input.commits[name])) throw reviewAgain()
  await assertPackSkills(scope, pack, input.names, deps)
  const commits = Object.fromEntries(input.names.map((n) => [n, input.commits[n] ?? '']))

  return writeAsPack(
    scope,
    pack.id,
    commits,
    deps,
    // A skill edited here is local content: the pack never replaces it, whatever the client
    // asks. Only files its own write left half way, taken over under the lock, are replaced.
    (mutationId, repairs) =>
      deps.update(
        scope,
        { names: input.names, commits: input.commits, overwriteEdited: repairs },
        { ...context, mutationId },
        packDownload(pack, deps),
      ),
    context.mutationId,
  )
}

/** Uninstalls the named skills of a pack, or all of them when `names` is absent. */
export async function removeSkillPack(
  scope: string,
  id: string,
  input: { names?: string[] },
  context: SkillMutationContext,
  deps = defaultSkillPackDeps,
) {
  const pack = skillPackSource(id, deps.sources)
  const names = input.names ?? (await packOrigins(scope, pack, deps)).map((origin) => origin.name)

  return withSkillLocks(scope, names, deps, async () => {
    await assertPackSkills(scope, pack, names, deps)
    for (const name of names)
      await deps.remove(scope, name, {
        ...context,
        mutationId: context.mutationId && `${context.mutationId}:${name}`,
      })

    await deps.provenance.forget(scope, names)

    return { removed: names }
  })
}
