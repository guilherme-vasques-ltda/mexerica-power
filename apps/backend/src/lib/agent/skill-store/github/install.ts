import { readBoundedBody } from '@/lib/agent/inbound-files'
import {
  getSkillManifest,
  listBuiltinSkillNames,
  putSkillObjects,
  skillObjectKeyForName,
  skillPackageExists,
} from '@/lib/agent/skill-store/service'
import { AppError } from '@/lib/errors'
import { mapPool } from '@/lib/concurrency'
import { pinnedFetch } from '@/lib/net/safe-outbound'
import { scanProblemError } from '@/mexerica/skill-validation/problem'

import { assess, GITHUB_SKILL_LIMITS, safePreviewLabels, validPreviewName } from './assess'
import { claimSkillNames, completedBefore } from './claims'
import { discoverSkills } from './discover'
import { recordSkillOrigin, skillContentHash, skillFileHashes } from './origin'
import { githubSourceLabel, parseGithubSource } from './source'
import { readRepoTarball, TARBALL_LIMITS } from './tarball'

import type { DiscoveredSkill } from './discover'
import type { GithubSkillSource } from './source'
import type { RepoArchive } from './tarball'
import type { SkillMutationContext } from '@/lib/agent/skill-store/service'
import type { SkillNote } from '@/mexerica/skill-validation/notes'
import type { SkillReadinessWarning } from '@/mexerica/skill-validation/readiness'

export type GithubSkillCandidate = {
  name: string
  description: string | null
  path: string
  fileCount: number
  totalBytes: number
  /** Links and other entries in the folder that are not installed. */
  skipped: string[]
  problem: { code: string; message: string; reason?: string } | null
  warnings?: SkillReadinessWarning[]
  /** What the person should know before installing, and where it is in the skill. */
  notes?: SkillNote[]
  /** The problem is one a person may accept in the app. */
  askable?: boolean
}

export type GithubSkillPreview = {
  repo: string
  ref: string | null
  subpath: string | null
  commitSha: string
  skills: GithubSkillCandidate[]
  truncated: boolean
}

export async function fetchRepoArchive(source: GithubSkillSource, ref: string | null) {
  const path = (ref ?? 'HEAD').split('/').map(encodeURIComponent).join('/')
  const url = `https://codeload.github.com/${source.owner}/${source.repo}/tar.gz/${path}`
  const response = await pinnedFetch(url, { signal: AbortSignal.timeout(60_000) }).catch(
    sourceUnavailable,
  )

  if (response.status === 404)
    throw new AppError(
      404,
      'source_not_found',
      'Repository or ref not found, or the repository is not public',
    )
  if (!response.ok) sourceUnavailable()
  const body = await readBoundedBody(response, TARBALL_LIMITS.compressedBytes).catch(
    sourceUnavailable,
  )

  if (!body) throw new AppError(413, 'archive_too_large', 'Repository archive is too large')
  const archive = readRepoTarball(body)

  if (!archive.commitSha || !/^[0-9a-f]{40}$/.test(archive.commitSha))
    throw new AppError(502, 'invalid_archive', 'Repository archive has no commit id')

  return archive as RepoArchive & { commitSha: string }
}

function sourceUnavailable(): never {
  throw new AppError(502, 'source_unavailable', 'The skill source is unavailable')
}

async function candidates(scope: string, archive: RepoArchive, subpath: string | null) {
  const [builtin, manifest] = await Promise.all([listBuiltinSkillNames(), getSkillManifest(scope)])
  const found = discoverSkills(archive.files, subpath)
  const listed = found.slice(0, GITHUB_SKILL_LIMITS.listed)
  const existing = new Set(manifest.skills.map((s) => s.name))

  // A truncated manifest can miss stored skills, so look each candidate up directly.
  if (manifest.truncated)
    for (const { name } of listed) if (await skillPackageExists(scope, name)) existing.add(name)
  const taken = { builtin: new Set(builtin), existing }
  const assessed: { skill: DiscoveredSkill; candidate: GithubSkillCandidate }[] = []

  await mapPool([...listed.entries()], 4, async ([index, skill]) => {
    const prefix = skill.path ? `${skill.path}/` : ''
    const { problem, warnings = [], ...told } = await assess(skill, taken)
    const withheld = problem && !told.askable
    const skipped = withheld
      ? []
      : archive.skipped
          .filter((path) => path.startsWith(prefix))
          .map((path) => path.slice(prefix.length))
    const showName =
      !withheld || (validPreviewName(skill.name) && (await safePreviewLabels([skill.name])))
    const candidate: GithubSkillCandidate = {
      name: showName ? skill.name : `#${String(index + 1)}`,
      description: withheld ? null : skill.description,
      path: withheld ? '' : skill.path,
      fileCount: skill.files.size,
      totalBytes: [...skill.files.values()].reduce((sum, data) => sum + data.byteLength, 0),
      skipped: (await safePreviewLabels(skipped)) ? skipped : [],
      problem,
      warnings,
      ...told,
    }

    assessed[index] = { skill, candidate }
  })

  return { assessed, truncated: found.length > listed.length }
}

export async function previewGithubSkills(
  scope: string,
  rawSource: string,
  download = fetchRepoArchive,
): Promise<GithubSkillPreview> {
  const source = parseGithubSource(rawSource)
  const archive = await download(source, source.ref)
  const { assessed, truncated } = await candidates(scope, archive, source.subpath)

  return {
    repo: githubSourceLabel(source),
    ref: source.ref,
    subpath: source.subpath && (await safePreviewLabels([source.subpath])) ? source.subpath : null,
    commitSha: archive.commitSha,
    skills: assessed.map((entry) => entry.candidate),
    truncated,
  }
}

/** Installs the named skills from exactly the commit the member previewed. */
async function writeSkill(
  scope: string,
  source: GithubSkillSource,
  commitSha: string,
  skill: DiscoveredSkill,
  context: SkillMutationContext,
) {
  const writes = [...skill.files].map(([path, body]) => ({
    key: skillObjectKeyForName(skill.name, path),
    body: Buffer.from(body),
  }))
  const saved = await putSkillObjects(scope, writes, context, { expectedEtags: {} })

  await recordSkillOrigin({
    scope,
    name: skill.name,
    repo: githubSourceLabel(source),
    ref: source.ref,
    path: skill.path,
    commitSha,
    contentHash: skillContentHash(skill.files),
    fileHashes: skillFileHashes(skill.files),
    installedEtags: Object.fromEntries(saved.map((object) => [object.key, object.etag])),
    linkedWithEdits: false,
    installedAt: new Date(),
    installedByUserId: context.actor.userId,
  })
}

export async function installGithubSkills(
  scope: string,
  input: { source: string; commitSha: string; names: string[] },
  context: SkillMutationContext,
  download = fetchRepoArchive,
): Promise<GithubSkillCandidate[]> {
  const source = parseGithubSource(input.source)
  const archive = await download(source, input.commitSha)

  if (archive.commitSha !== input.commitSha)
    throw new AppError(
      409,
      'source_changed',
      'Repository archive does not match the previewed commit',
    )
  const { assessed } = await candidates(scope, archive, source.subpath)
  const mutationOf = (name: string) => context.mutationId && `${context.mutationId}:${name}`
  const chosen = []

  for (const name of input.names) {
    const entry = assessed.find((item) => item.skill.name === name || item.candidate.name === name)

    if (!entry) throw new AppError(404, 'skill_not_found', 'The skill is not in this source')
    const replay = await completedBefore(mutationOf(name))
    const { problem, askable } = entry.candidate
    const accepted = askable && context.acceptsRemoteCode?.includes(name)

    if (problem && !(replay && problem.code === 'exists') && !accepted)
      throw scanProblemError(problem)
    chosen.push({ ...entry, replay })
  }
  const release = await claimSkillNames(scope, input.names, mutationOf)

  try {
    for (const { skill, replay } of chosen)
      if (!replay && (await skillPackageExists(scope, skill.name)))
        throw new AppError(409, 'skill_exists', 'A skill with this name already exists')
    for (const { skill } of chosen) {
      await context.confirmAccess?.()
      await writeSkill(scope, source, archive.commitSha, skill, {
        ...context,
        mutationId: mutationOf(skill.name),
      })
    }
  } finally {
    await release()
  }

  return chosen.map((entry) => ({ ...entry.candidate, problem: null }))
}
