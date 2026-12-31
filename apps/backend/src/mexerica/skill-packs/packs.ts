import {
  fetchRepoArchive,
  installGithubSkills,
  previewGithubSkills,
} from '@/lib/agent/skill-store/github/install'
import { checkGithubSkillUpdates, updateGithubSkills } from '@/lib/agent/skill-store/github/updates'
import { parseGithubSource } from '@/lib/agent/skill-store/github/source'
import { deleteSkillByName, skillPackageExists } from '@/lib/agent/skill-store/service'
import { AppError } from '@/lib/errors'

import { executablesIn } from './executables'
import { stillBehind } from './notices'
import { locks } from './locks'
import { offered } from './offered'
import { writeAsPack } from './pack-writes'
import { provenance } from './provenance'
import { reviewedCommits, reviews } from './reviews'
import { fromPack, packRepo, SKILL_PACK_SOURCES, skillPackSource } from './sources'
import { storedScopeOrigins } from './stored-origins'
import { scopeUpdateId, scopeUpdates } from './watch'

import type { Locks } from './locks'
import type { PackOrigin, Provenance } from './provenance'
import type { Reviews } from './reviews'
import type { SkillPackSource } from './sources'
import type { ScopeUpdate } from './watch'
import type { GithubSkillCandidate } from '@/lib/agent/skill-store/github/install'
import type { GithubSkillUpdate } from '@/lib/agent/skill-store/github/updates'
import type { SkillMutationContext } from '@/lib/agent/skill-store/service'

type Download = typeof fetchRepoArchive
export type Archive = Awaited<ReturnType<Download>>

export type SkillPackDeps = {
  sources: readonly SkillPackSource[]
  download: Download
  origins: (scope: string) => Promise<PackOrigin[]>
  preview: typeof previewGithubSkills
  install: typeof installGithubSkills
  checkUpdates: typeof checkGithubSkillUpdates
  update: typeof updateGithubSkills
  remove: (scope: string, name: string, context: SkillMutationContext) => Promise<unknown>
  skillExists: (scope: string, name: string) => Promise<boolean>
  /** Commits downloaded from the source's default branch by this server. */
  offered: typeof offered
  reviews: Reviews
  provenance: Provenance
  locks: Locks
  /** What the last background check found for this pack in this scope. */
  pendingUpdate: (scope: string, packId: string) => Promise<ScopeUpdate | null>
}

export const defaultSkillPackDeps: SkillPackDeps = {
  sources: SKILL_PACK_SOURCES,
  download: fetchRepoArchive,
  origins: storedScopeOrigins,
  preview: previewGithubSkills,
  install: installGithubSkills,
  checkUpdates: checkGithubSkillUpdates,
  update: updateGithubSkills,
  remove: deleteSkillByName,
  skillExists: skillPackageExists,
  offered,
  reviews,
  provenance,
  locks,
  pendingUpdate: (scope, packId) => scopeUpdates().findOne({ _id: scopeUpdateId(scope, packId) }),
}

export type InstalledPackSkill = {
  name: string
  path: string
  commitSha: string
  installedAt: string
}

export type SkillPackCandidate = GithubSkillCandidate & {
  /** Scripts and binaries in the skill, shown before installing. */
  executables: string[]
}

export type SkillPackUpdate = GithubSkillUpdate & {
  /** Scripts and binaries this update adds or changes. */
  executables: string[]
}

const LICENSE_FILES = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING', 'LICENCE']
const LICENSE_TEXT_LIMIT = 8_000

const sameRepo = (a: string, b: string) => a === b

function packSummary(pack: SkillPackSource) {
  return {
    id: pack.id,
    repo: packRepo(pack),
    title: pack.title,
    publisher: pack.publisher,
    description: pack.description,
    homepage: pack.homepage,
    license: pack.license.spdx,
  }
}

/** The pack's files at `ref`, or at the commit we chose; null past its size limit. */
export async function packArchive(
  pack: SkillPackSource,
  ref: string | null,
  download: Download,
): Promise<Archive | null> {
  const archive = await download(parseGithubSource(packRepo(pack)), pack.commit ?? ref)
  const bytes = [...archive.files.values()].reduce((sum, data) => sum + data.byteLength, 0)

  if (bytes > pack.maxBytes) return null

  return pack.adapt ? { ...archive, files: pack.adapt(archive.files) } : archive
}

/**
 * Downloads only this pack's repository, refuses an archive past its size limit,
 * and hands each archive to `seen`. Any other repository reads as missing, so an
 * update check never downloads skills that are not part of the pack.
 */
export function packDownload(
  pack: SkillPackSource,
  deps: SkillPackDeps,
  seen?: (a: Archive) => void,
  refs: 'pinned' | 'head' = 'pinned',
) {
  return async (...args: Parameters<Download>): Promise<Archive> => {
    const [source, ref] = args

    // A check reads the default branch only: a skill added at a branch or tag is not the pack's.
    if (
      !sameRepo(`${source.owner}/${source.repo}`, packRepo(pack)) ||
      (refs === 'head' && ref !== null)
    )
      throw new AppError(404, 'source_not_found', 'Not part of this skill pack')
    const known = pack.commit
      ? ref === pack.commit
      : ref !== null && (await deps.offered.has(pack, ref))

    if (ref !== null && !known)
      throw new AppError(
        409,
        'skill_pack_unknown_commit',
        'This version is not on the official source, review the pack again',
      )
    const archive = await packArchive(pack, ref, deps.download)

    if (!archive)
      throw new AppError(413, 'skill_pack_too_large', 'This skill pack is larger than allowed')
    if (ref === null) await deps.offered.record(pack, archive.commitSha)
    seen?.(archive)

    return archive
  }
}

function licenseOf(pack: SkillPackSource, archive: Archive) {
  const file = LICENSE_FILES.find((name) => archive.files.has(name))
  const text = file
    ? new TextDecoder().decode(archive.files.get(file)).slice(0, LICENSE_TEXT_LIMIT)
    : null

  return {
    spdx: pack.license.spdx,
    file: file ?? null,
    text,
    /** False when the source no longer carries the license we checked. */
    matches: text?.includes(pack.license.marker) === true,
  }
}

export async function packOrigins(scope: string, pack: SkillPackSource, deps: SkillPackDeps) {
  return (await deps.origins(scope)).filter((origin) => fromPack(origin, pack))
}

export async function listSkillPacks(scope: string, deps = defaultSkillPackDeps) {
  const origins = await deps.origins(scope)

  return Promise.all(
    deps.sources.map(async (pack) => {
      const own = origins.filter((origin) => fromPack(origin, pack))
      const pending = await deps.pendingUpdate(scope, pack.id)
      const names = pending ? stillBehind(pending, own) : []

      return {
        ...packSummary(pack),
        installed: own
          .map((origin): InstalledPackSkill => ({
            name: origin.name,
            path: origin.path,
            commitSha: origin.commitSha,
            installedAt: origin.installedAt.toISOString(),
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
        /** Found by the background check; null when every installed skill is current. */
        update:
          pending && names.length > 0
            ? {
                latestCommit: pending.latestCommit,
                names,
                checkedAt: pending.checkedAt.toISOString(),
              }
            : null,
      }
    }),
  )
}

export async function previewSkillPack(
  scope: string,
  id: string,
  userId: string,
  deps = defaultSkillPackDeps,
) {
  const pack = skillPackSource(id, deps.sources)
  let archive: Archive | null = null
  const preview = await deps.preview(
    scope,
    packRepo(pack),
    packDownload(pack, deps, (seen) => {
      archive = seen
    }),
  )
  const read = archive as Archive | null

  if (!read) throw new AppError(502, 'source_unavailable', 'The skill pack could not be read')
  const skills: SkillPackCandidate[] = preview.skills.map((skill) => ({
    ...skill,
    executables: skill.problem ? [] : executablesIn(read.files, skill.path),
  }))

  const reviewId = await deps.reviews.issue({
    userId,
    scope,
    packId: pack.id,
    kind: 'install',
    commits: Object.fromEntries(
      skills.filter((s) => s.problem === null).map((s) => [s.name, preview.commitSha]),
    ),
  })

  return {
    ...packSummary(pack),
    commitSha: preview.commitSha,
    license: licenseOf(pack, read),
    skills,
    truncated: preview.truncated,
    /** Names this preview, for the install that follows it. */
    reviewId,
  }
}

export async function installSkillPack(
  scope: string,
  id: string,
  input: { commitSha: string; names: string[]; reviewId: string },
  context: SkillMutationContext,
  deps = defaultSkillPackDeps,
) {
  const pack = skillPackSource(id, deps.sources)
  const expected = {
    userId: context.actor.userId,
    scope,
    packId: pack.id,
    kind: 'install' as const,
  }
  const reviewed = await reviewedCommits(deps.reviews, input.reviewId, expected, input.names)

  if (input.names.some((name) => reviewed[name] !== input.commitSha)) throw reviewAgain()
  const commits = Object.fromEntries(input.names.map((name) => [name, input.commitSha]))

  return writeAsPack(
    scope,
    pack.id,
    commits,
    deps,
    (mutationId) =>
      deps.install(
        scope,
        { source: packRepo(pack), commitSha: input.commitSha, names: input.names },
        { ...context, mutationId },
        packDownload(pack, deps),
      ),
    context.mutationId,
  )
}

export const reviewAgain = () =>
  new AppError(409, 'skill_pack_review_required', 'Review the skill pack again before confirming')
