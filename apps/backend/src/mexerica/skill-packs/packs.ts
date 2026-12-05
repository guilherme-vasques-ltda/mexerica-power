import {
  fetchRepoArchive,
  installGithubSkills,
  previewGithubSkills,
} from '@/lib/agent/skill-store/github/install'
import { listSkillOrigins } from '@/lib/agent/skill-store/github/origin'
import { checkGithubSkillUpdates, updateGithubSkills } from '@/lib/agent/skill-store/github/updates'
import { deleteSkillByName, skillPackageExists } from '@/lib/agent/skill-store/service'
import { AppError } from '@/lib/errors'

import { executablesAmong, executablesIn } from './executables'
import { onDefaultBranch } from './github'
import { stillBehind } from './notices'
import { packRepo, SKILL_PACK_SOURCES, skillPackSource } from './sources'
import { scopeUpdateId, scopeUpdates } from './watch'

import type { SkillPackSource } from './sources'
import type { ScopeUpdate } from './watch'
import type { GithubSkillCandidate } from '@/lib/agent/skill-store/github/install'
import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'
import type { GithubSkillUpdate } from '@/lib/agent/skill-store/github/updates'
import type { SkillMutationContext } from '@/lib/agent/skill-store/service'

type Download = typeof fetchRepoArchive
type Archive = Awaited<ReturnType<Download>>

export type SkillPackDeps = {
  sources: readonly SkillPackSource[]
  download: Download
  origins: (scope: string) => Promise<SkillOrigin[]>
  preview: typeof previewGithubSkills
  install: typeof installGithubSkills
  checkUpdates: typeof checkGithubSkillUpdates
  update: typeof updateGithubSkills
  remove: (scope: string, name: string, context: SkillMutationContext) => Promise<unknown>
  /** Whether a commit is on the source's default branch, not only reachable under its name. */
  onDefaultBranch: (pack: SkillPackSource, sha: string) => Promise<boolean>
  /** What the last background check found for this pack in this scope. */
  pendingUpdate: (scope: string, packId: string) => Promise<ScopeUpdate | null>
}

/** Origins whose skill is still stored: deleting a skill keeps its origin record. */
async function storedOrigins(scope: string): Promise<SkillOrigin[]> {
  const origins = await listSkillOrigins(scope)
  const stored = await Promise.all(origins.map((origin) => skillPackageExists(scope, origin.name)))

  return origins.filter((_, i) => stored[i])
}

export const defaultSkillPackDeps: SkillPackDeps = {
  sources: SKILL_PACK_SOURCES,
  download: fetchRepoArchive,
  origins: storedOrigins,
  preview: previewGithubSkills,
  install: installGithubSkills,
  checkUpdates: checkGithubSkillUpdates,
  update: updateGithubSkills,
  remove: deleteSkillByName,
  onDefaultBranch,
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

/**
 * Downloads only this pack's repository, refuses an archive past its size limit,
 * and hands each archive to `seen`. Any other repository reads as missing, so an
 * update check never downloads skills that are not part of the pack.
 */
function packDownload(pack: SkillPackSource, deps: SkillPackDeps, seen?: (a: Archive) => void) {
  return async (...args: Parameters<Download>): Promise<Archive> => {
    const [source, ref] = args

    if (!sameRepo(`${source.owner}/${source.repo}`, packRepo(pack)))
      throw new AppError(404, 'source_not_found', 'Not part of this skill pack')
    if (ref !== null && !(await deps.onDefaultBranch(pack, ref)))
      throw new AppError(
        409,
        'skill_pack_unknown_commit',
        'This version is not on the official source, review the pack again',
      )
    const archive = await deps.download(...args)
    const bytes = [...archive.files.values()].reduce((sum, data) => sum + data.byteLength, 0)

    if (bytes > pack.maxBytes)
      throw new AppError(413, 'skill_pack_too_large', 'This skill pack is larger than allowed')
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

async function packOrigins(scope: string, pack: SkillPackSource, deps: SkillPackDeps) {
  return (await deps.origins(scope)).filter((origin) => sameRepo(origin.repo, packRepo(pack)))
}

export async function listSkillPacks(scope: string, deps = defaultSkillPackDeps) {
  const origins = await deps.origins(scope)

  return Promise.all(
    deps.sources.map(async (pack) => {
      const own = origins.filter((origin) => sameRepo(origin.repo, packRepo(pack)))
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

export async function previewSkillPack(scope: string, id: string, deps = defaultSkillPackDeps) {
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
    executables: executablesIn(read.files, skill.path),
  }))

  return {
    ...packSummary(pack),
    commitSha: preview.commitSha,
    license: licenseOf(pack, read),
    skills,
    truncated: preview.truncated,
  }
}

export async function installSkillPack(
  scope: string,
  id: string,
  input: { commitSha: string; names: string[] },
  context: SkillMutationContext,
  deps = defaultSkillPackDeps,
) {
  const pack = skillPackSource(id, deps.sources)

  return deps.install(
    scope,
    { source: packRepo(pack), commitSha: input.commitSha, names: input.names },
    context,
    packDownload(pack, deps),
  )
}

export async function checkSkillPackUpdates(
  scope: string,
  id: string,
  deps = defaultSkillPackDeps,
): Promise<SkillPackUpdate[]> {
  const pack = skillPackSource(id, deps.sources)
  const archives = new Map<string, Archive>()
  const reports = await deps.checkUpdates(
    scope,
    packDownload(pack, deps, (archive) => archives.set(archive.commitSha, archive)),
  )

  return reports
    .filter((report) => sameRepo(report.repo, packRepo(pack)))
    .map((report) => {
      const archive = report.latestCommit ? archives.get(report.latestCommit) : undefined
      const touched = [...report.changes.added, ...report.changes.changed]

      return {
        ...report,
        executables: archive ? executablesAmong(archive.files, report.path, touched) : [],
      }
    })
}

/** Names that are not skills this pack installed in `scope` are refused. */
async function assertPackSkills(
  scope: string,
  pack: SkillPackSource,
  names: string[],
  deps: SkillPackDeps,
) {
  const owned = new Set((await packOrigins(scope, pack, deps)).map((origin) => origin.name))
  const stranger = names.find((name) => !owned.has(name))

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
  input: { names: string[]; overwriteEdited: string[]; commits: Record<string, string> },
  context: SkillMutationContext,
  deps = defaultSkillPackDeps,
) {
  const pack = skillPackSource(id, deps.sources)

  await assertPackSkills(scope, pack, input.names, deps)

  return deps.update(scope, input, context, packDownload(pack, deps))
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

  await assertPackSkills(scope, pack, names, deps)
  for (const name of names)
    await deps.remove(scope, name, {
      ...context,
      mutationId: context.mutationId && `${context.mutationId}:${name}`,
    })

  return { removed: names }
}
