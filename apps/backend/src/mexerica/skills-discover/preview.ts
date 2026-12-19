// Before installing a skill found on skills.sh, the person sees exactly what
// would come in, from the author's repository and not from skills.sh: the
// commit, the license, every file, the scripts among them and any check that
// fails. The install that follows is the plain GitHub install at that commit.
import { discoverSkills } from '@/lib/agent/skill-store/github/discover'
import { fetchRepoArchive, previewGithubSkills } from '@/lib/agent/skill-store/github/install'
import { githubSourceLabel, parseGithubSource } from '@/lib/agent/skill-store/github/source'
import { byCodeUnit } from '@/lib/agent/sort-order'
import { AppError } from '@/lib/errors'

import { executablesIn } from '../skill-packs/executables'

import type { GithubSkillCandidate } from '@/lib/agent/skill-store/github/install'

export type DiscoverPreview = {
  repo: string
  commitSha: string
  /** The source the install sends: the repository and the skill's folder. */
  source: string
  skill: GithubSkillCandidate
  files: string[]
  executables: string[]
  /** The first line of the repository's license file, or null when it has none. */
  license: string | null
}

const MAX_FILES_SHOWN = 200

function licenseLine(files: Map<string, Uint8Array>): string | null {
  const name = [...files.keys()].find((path) =>
    /^(LICENSE|LICENCE|COPYING)(\.[a-z]+)?$/i.test(path),
  )
  const data = name ? files.get(name) : undefined

  if (!data) return null
  const first = new TextDecoder()
    .decode(data.subarray(0, 2048))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean)

  return first ? first.slice(0, 120) : null
}

/** `id` is `owner/repo/skill`, as skills.sh names it. */
export async function previewDiscovered(
  scope: string,
  id: string,
  download = fetchRepoArchive,
): Promise<DiscoverPreview> {
  const [owner = '', repo = '', ...rest] = id.split('/')
  const skillId = rest.join('/')
  const source = parseGithubSource(`${owner}/${repo}`)

  if (!skillId) throw new AppError(400, 'invalid_source', 'expected owner/repo/skill')
  const archive = await download(source, null)
  const found = discoverSkills(archive.files, null)
  const match =
    found.find((skill) => skill.name === skillId) ??
    found.find((skill) => skill.path.split('/').at(-1) === skillId)

  if (!match) throw new AppError(404, 'skill_not_in_source', 'The skill is not in this repository')
  const label = githubSourceLabel(source)
  const installSource = match.path ? `${label}/${match.path}` : label
  const preview = await previewGithubSkills(scope, installSource, async () => archive)
  const skill =
    preview.skills.find((candidate) => candidate.path === match.path) ?? preview.skills[0]

  if (!skill) throw new AppError(404, 'skill_not_in_source', 'The skill is not in this repository')

  return {
    repo: label,
    commitSha: archive.commitSha,
    source: installSource,
    skill,
    files: [...match.files.keys()].sort(byCodeUnit).slice(0, MAX_FILES_SHOWN),
    executables: executablesIn(match.files, ''),
    license: licenseLine(archive.files),
  }
}
