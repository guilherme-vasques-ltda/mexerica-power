// Links a skill that was added by hand to its folder on GitHub. Nothing is
// written to the skill: the link records what is stored now as the starting
// point, so the next check shows exactly what the GitHub version would change,
// and the person updates from there after reviewing it, as any update. The route
// holds the skill first, which also refuses a skill that belongs to a pack.
import { discoverSkills } from '@/lib/agent/skill-store/github/discover'
import { fetchRepoArchive } from '@/lib/agent/skill-store/github/install'
import {
  recordSkillOrigin,
  skillContentHash,
  skillFileHashes,
} from '@/lib/agent/skill-store/github/origin'
import { githubSourceLabel, parseGithubSource } from '@/lib/agent/skill-store/github/source'
import { normalizeSkillScope } from '@/lib/agent/skill-store/scope'
import { validateSkillName } from '@/lib/agent/skill-store/service'
import { listSkillPackageObjects, requireSkillsStore } from '@/lib/agent/skill-store/service/shared'
import { AppError } from '@/lib/errors'
import { mapPool } from '@/lib/concurrency'

export type LinkResult = {
  repo: string
  ref: string | null
  path: string
  commitSha: string
  /** The stored skill already matches the GitHub folder. */
  upToDate: boolean
}

async function storedFiles(scope: string, name: string) {
  const s3 = requireSkillsStore(scope)
  const objects = await listSkillPackageObjects(s3, scope, name)
  const prefix = `${scope}/skills/${name}/`
  const files = new Map<string, Uint8Array>()

  await mapPool(objects, 8, async (object) => {
    files.set(object.key.slice(prefix.length), new Uint8Array(await s3.getObjectBody(object.key)))
  })

  return {
    files,
    etags: Object.fromEntries(objects.map((o) => [o.key.slice(scope.length + 1), o.etag])),
  }
}

export async function linkSkill(
  rawScope: string,
  rawName: string,
  rawSource: string,
  userId: string,
  download = fetchRepoArchive,
): Promise<LinkResult> {
  const scope = normalizeSkillScope(rawScope)
  const name = validateSkillName(rawName)
  const stored = await storedFiles(scope, name)

  if (stored.files.size === 0) throw new AppError(404, 'skill_not_found', 'Skill not found')
  const source = parseGithubSource(rawSource)
  const archive = await download(source, source.ref)
  const found = discoverSkills(archive.files, source.subpath)
  const match =
    found.find((skill) => source.subpath !== null && skill.path === source.subpath) ??
    found.find((skill) => skill.name === name) ??
    (found.length === 1 ? found[0] : undefined)

  if (!match)
    throw new AppError(404, 'skill_not_in_source', 'No skill with this name in that folder')
  const contentHash = skillContentHash(stored.files)

  await recordSkillOrigin({
    scope,
    name,
    repo: githubSourceLabel(source),
    ref: source.ref,
    path: match.path,
    commitSha: archive.commitSha,
    contentHash,
    fileHashes: skillFileHashes(stored.files),
    installedEtags: stored.etags,
    linkedWithEdits: skillContentHash(match.files) !== contentHash,
    installedAt: new Date(),
    installedByUserId: userId,
  })

  return {
    repo: githubSourceLabel(source),
    ref: source.ref,
    path: match.path,
    commitSha: archive.commitSha,
    upToDate: skillContentHash(match.files) === contentHash,
  }
}
