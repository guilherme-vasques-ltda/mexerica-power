import { byCodeUnit } from '@/lib/agent/sort-order'
import { executablesAmong } from '@/mexerica/skill-packs/executables'
import { sameSkillEtags } from '@/mexerica/skill-validation/store-snapshot'

import { discoverSkills } from './discover'
import { assess } from './assess'
import { skillContentHash, skillFileHashes } from './origin'

import type { DiscoveredSkill } from './discover'
import type { GithubSkillCandidate } from './install'
import type { SkillOrigin } from './origin'
import type { InstructionComparison } from './update-review'

export type GithubSkillUpdate = {
  name: string
  repo: string
  ref: string | null
  path: string
  installedCommit: string
  latestCommit: string | null
  status: 'up_to_date' | 'update_available' | 'source_missing'
  /** Changed in Nuphos since install; updating replaces those edits. */
  edited: boolean
  /** Upstream changes since install, by path inside the skill folder. */
  changes: { added: string[]; changed: string[]; removed: string[] }
  /** Files changed, added or deleted here since install, which updating undoes. */
  edits?: string[]
  /** Scripts and binaries among the added and changed files. */
  executables?: string[]
  /** Why the upstream version cannot be installed, if it cannot. */
  problem: GithubSkillCandidate['problem']
  skipped?: boolean
  reviewKey?: string
  instructions?: InstructionComparison | null
  pendingApproval?: boolean
}

export type Inspected = {
  report: GithubSkillUpdate
  origin: SkillOrigin
  upstream: DiscoveredSkill | null
  /** Package ETags when inspected, to catch edits made while the update runs. */
  current: Record<string, string>
  /** Hash of the upstream folder; null when it is gone. */
  content: string | null
}

export type Tracked = { origin: SkillOrigin; current: Record<string, string> }

const NO_CHANGES = { added: [], changed: [], removed: [] }

function editsSince({ name, installedEtags }: SkillOrigin, current: Record<string, string>) {
  return [...new Set([...Object.keys(installedEtags), ...Object.keys(current)])]
    .filter((key) => installedEtags[key] !== current[key])
    .map((key) => key.slice(`skills/${name}/`.length))
    .sort(byCodeUnit)
}

function changesSince(origin: SkillOrigin, hashes: Record<string, string>) {
  const before = origin.fileHashes

  // Without a per-file baseline, every upstream file may have changed.
  if (!before) return { added: [], changed: Object.keys(hashes), removed: [] }

  return {
    added: Object.keys(hashes).filter((path) => !(path in before)),
    changed: Object.keys(hashes).filter((path) => path in before && before[path] !== hashes[path]),
    removed: Object.keys(before).filter((path) => !(path in hashes)),
  }
}

export async function inspect(
  origin: SkillOrigin,
  archive: { commitSha: string; files: Map<string, Uint8Array> },
  current: Record<string, string>,
): Promise<Inspected> {
  const found = discoverSkills(archive.files, origin.path || null).find(
    (skill) => skill.path === origin.path,
  )
  const base = {
    name: origin.name,
    repo: origin.repo,
    ref: origin.ref,
    path: origin.path,
    installedCommit: origin.commitSha,
    latestCommit: archive.commitSha,
    edited: !sameSkillEtags(current, origin.installedEtags),
    edits: editsSince(origin, current),
    executables: [],
  }

  if (!found) {
    const report = {
      ...base,
      status: 'source_missing' as const,
      changes: NO_CHANGES,
      problem: null,
    }

    return { report, origin, upstream: null, current, content: null }
  }
  const upstream = { ...found, name: origin.name }
  const content = skillContentHash(found.files)
  const unchanged = content === origin.contentHash
  const empty = { builtin: new Set<string>(), existing: new Set<string>() }
  const problem = unchanged ? null : (await assess(upstream, empty)).problem
  const changes = problem ? NO_CHANGES : changesSince(origin, skillFileHashes(found.files))
  const report: GithubSkillUpdate = {
    ...base,
    // A manually linked local copy can differ even at the same revision.
    edited:
      base.edited ||
      Boolean(origin.linkedWithEdits) ||
      (!unchanged && origin.commitSha === archive.commitSha),
    path: problem ? '' : base.path,
    status: unchanged ? 'up_to_date' : 'update_available',
    changes,
    executables: executablesAmong(found.files, '', [...changes.added, ...changes.changed]),
    problem,
  }

  return { report, origin, upstream, current, content }
}

export function sourceGone({ origin, current }: Tracked): Inspected {
  const report: GithubSkillUpdate = {
    name: origin.name,
    repo: origin.repo,
    ref: origin.ref,
    path: origin.path,
    installedCommit: origin.commitSha,
    latestCommit: null,
    status: 'source_missing',
    edited: !sameSkillEtags(current, origin.installedEtags),
    edits: editsSince(origin, current),
    executables: [],
    changes: NO_CHANGES,
    problem: null,
  }

  return { report, origin, upstream: null, current, content: null }
}
