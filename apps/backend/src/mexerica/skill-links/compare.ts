// What a linked skill's source holds now, against what was installed.
import { discoverSkills } from '@/lib/agent/skill-store/github/discover'
import { skillContentHash, skillFileHashes } from '@/lib/agent/skill-store/github/origin'
import { byCodeUnit } from '@/lib/agent/sort-order'

import { executablesAmong } from '../skill-packs/executables'

import type { LinkChanges, LinkUpdate, SkillLink } from './store'
import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'
import type { RepoArchive } from '@/lib/agent/skill-store/github/tarball'

/** Raise it when a change here gives another answer for the same files, so stored answers are redone. */
export const COMPARE_RULES = 2

export type Archive = RepoArchive & { commitSha: string }

/** Changes since the install, by path inside the skill folder. */
export function changesSince(origin: SkillOrigin, hashes: Record<string, string>): LinkChanges {
  const before = origin.fileHashes

  if (!before) return { added: [], changed: Object.keys(hashes).sort(byCodeUnit), removed: [] }

  return {
    added: Object.keys(hashes)
      .filter((path) => !(path in before))
      .sort(byCodeUnit),
    changed: Object.keys(hashes)
      .filter((path) => path in before && before[path] !== hashes[path])
      .sort(byCodeUnit),
    removed: Object.keys(before)
      .filter((path) => !(path in hashes))
      .sort(byCodeUnit),
  }
}

/** What the source holds for `origin` at `archive`: null when it matches what is installed. */
export function compare(
  origin: SkillOrigin,
  archive: Archive,
): Pick<SkillLink, 'update' | 'missing'> {
  const found = discoverSkills(archive.files, origin.path || null).find(
    (skill) => skill.path === origin.path,
  )

  if (!found) return { update: null, missing: true }
  const content = skillContentHash(found.files)

  if (content === origin.contentHash) return { update: null, missing: false }
  const changes = changesSince(origin, skillFileHashes(found.files))
  const update: LinkUpdate = {
    latestCommit: archive.commitSha,
    content,
    changes,
    executables: executablesAmong(found.files, '', [...changes.added, ...changes.changed]),
  }

  return { update, missing: false }
}
