// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readBoundedBody } from '@/lib/agent/inbound-files'
import {
  getSkillManifest,
  listBuiltinSkillNames,
  MAX_SKILL_UPLOAD_BYTES,
  putSkillObjects,
  skillObjectKeyForName,
  skillPackageExists,
  validateSkillName,
  validateSkillRelativePath,
} from '@/lib/agent/skill-store/service'
import { AppError } from '@/lib/errors'
import { mapPool } from '@/lib/concurrency'
import { pinnedFetch } from '@/lib/net/safe-outbound'
import { findEmbeddedSecret } from '@/lib/secrets/scan'
import { scanProblem, scanProblemError } from '@/mexerica/skill-validation/problem'
import { scanSkill, SKILL_SCAN_LIMITS } from '@/mexerica/skill-validation/scan'

import { claimSkillNames, completedBefore } from './claims'
import { discoverSkills } from './discover'
import { recordSkillOrigin, skillContentHash, skillFileHashes } from './origin'
import { githubSourceLabel, parseGithubSource } from './source'
import { readRepoTarball, TARBALL_LIMITS } from './tarball'

import type { DiscoveredSkill } from './discover'
import type { GithubSkillSource } from './source'
import type { RepoArchive } from './tarball'
import type { SkillMutationContext } from '@/lib/agent/skill-store/service'
import type { SkillReadinessWarning } from '@/mexerica/skill-validation/readiness'

// `files` is half of what one runtime bundle carries (MAX_RUNTIME_SKILL_FILES, 2,000
// for the built-in skills and all of a team's together). Past the bundle's limit the
// sync fails for the whole team, so one skill may not fill it on its own.
export const GITHUB_SKILL_LIMITS = { ...SKILL_SCAN_LIMITS, listed: 100 }

export type GithubSkillCandidate = {
  name: string
  description: string | null
  path: string
  fileCount: number
  totalBytes: number
  /** Links and other entries in the folder that are not installed. */
  skipped: string[]
  problem: { code: string; message: string } | null
  warnings?: SkillReadinessWarning[]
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

async function safePreviewLabels(labels: string[]): Promise<boolean> {
  if (labels.length === 0) return true
  const text = labels.join('\n')

  if (text.length > 32_000) return false
  try {
    return !(await findEmbeddedSecret(text, AbortSignal.timeout(250)))
  } catch {
    return false
  }
}

const fail = (code: string, message: string) => ({ code, message })

export type Taken = { builtin: Set<string>; existing: Set<string> }

function validPreviewName(name: string): boolean {
  if (name.length > 1024) return false

  try {
    return validateSkillName(name) === name
  } catch {
    return false
  }
}

export async function assess(
  skill: DiscoveredSkill,
  taken: Taken,
  onReadiness?: (warnings: SkillReadinessWarning[]) => void,
): Promise<GithubSkillCandidate['problem']> {
  const sizes = [...skill.files.values()].map((data) => data.byteLength)

  if (skill.malformed) return fail('malformed', 'SKILL.md needs a name and a description')
  if (!validPreviewName(skill.name)) return fail('invalid_name', 'Skill name is not valid')
  if (sizes.length > GITHUB_SKILL_LIMITS.files)
    return fail(
      'too_many_files',
      `Has ${sizes.length.toLocaleString('en-US')} files; a skill can have at most ${GITHUB_SKILL_LIMITS.files.toLocaleString('en-US')}`,
    )
  if (
    sizes.some((size) => size > MAX_SKILL_UPLOAD_BYTES) ||
    sizes.reduce((a, b) => a + b, 0) > GITHUB_SKILL_LIMITS.bytes
  )
    return fail('too_large', 'Skill is too large')
  for (const path of skill.files.keys()) {
    try {
      validateSkillRelativePath(path)
    } catch {
      return fail('unsafe_path', 'Skill has an unsupported file path')
    }
  }
  const result = await scanSkill(
    new Map([...skill.files].map(([path, data]) => [path, Buffer.from(data)])),
    { sourcePath: skill.path, readinessName: skill.name },
  )

  if (result.outcome === 'pass') {
    if (!(await safePreviewLabels([skill.name]))) return scanProblem('incomplete')
    if (taken.builtin.has(skill.name))
      return fail('reserved_name', 'A built-in skill uses this name')
    if (taken.existing.has(skill.name))
      return fail('exists', 'A skill with this name already exists')
    onReadiness?.(result.warnings)

    return null
  }
  if (result.reason === 'secret') return fail('secret', 'Skill appears to contain a secret')
  if (result.reason === 'unsafe_path')
    return fail('unsafe_path', 'Skill has an unsupported file path')

  return scanProblem(result.outcome)
}

async function candidates(scope: string, archive: RepoArchive, subpath: string | null) {
  const [builtin, manifest] = await Promise.all([
    listBuiltinSkillNames(),
    getSkillManifest(scope, true),
  ])
  const found = discoverSkills(archive.files, subpath)
  const listed = found.slice(0, GITHUB_SKILL_LIMITS.listed)
  const existing = new Set(
    [...manifest.skills, ...(manifest.archivedSkills ?? [])].map((s) => s.name),
  )

  // A truncated manifest can miss stored skills, so look each candidate up directly.
  if (manifest.truncated)
    for (const { name } of listed) if (await skillPackageExists(scope, name)) existing.add(name)
  const taken = { builtin: new Set(builtin), existing }
  const assessed: { skill: DiscoveredSkill; candidate: GithubSkillCandidate }[] = []

  await mapPool([...listed.entries()], 4, async ([index, skill]) => {
    const prefix = skill.path ? `${skill.path}/` : ''
    let warnings: SkillReadinessWarning[] = []
    const problem = await assess(skill, taken, (readinessWarnings) => {
      warnings = readinessWarnings
    })
    const skipped = problem
      ? []
      : archive.skipped
          .filter((path) => path.startsWith(prefix))
          .map((path) => path.slice(prefix.length))
    const showName =
      !problem || (validPreviewName(skill.name) && (await safePreviewLabels([skill.name])))
    const candidate: GithubSkillCandidate = {
      name: showName ? skill.name : `#${String(index + 1)}`,
      description: problem ? null : skill.description,
      path: problem ? '' : skill.path,
      fileCount: skill.files.size,
      totalBytes: [...skill.files.values()].reduce((sum, data) => sum + data.byteLength, 0),
      skipped: (await safePreviewLabels(skipped)) ? skipped : [],
      problem,
      warnings,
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
    const { problem } = entry.candidate

    if (problem && !(replay && problem.code === 'exists')) throw scanProblemError(problem)
    chosen.push({ ...entry, replay })
  }
  const release = await claimSkillNames(scope, input.names, mutationOf)

  try {
    for (const { skill, replay } of chosen)
      if (!replay && (await skillPackageExists(scope, skill.name)))
        throw new AppError(409, 'skill_exists', 'A skill with this name already exists')
    for (const { skill } of chosen)
      await writeSkill(scope, source, archive.commitSha, skill, {
        ...context,
        mutationId: mutationOf(skill.name),
      })
  } finally {
    await release()
  }

  return chosen.map((entry) => ({ ...entry.candidate, problem: null }))
}
