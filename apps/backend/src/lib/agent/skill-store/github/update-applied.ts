import { skillObjectKey } from '@/lib/agent/skill-store/scope'
import { skillObjectKeyForName } from '@/lib/agent/skill-store/service'
import { requireSkillsStore } from '@/lib/agent/skill-store/service/shared'

import { advanceSkillOrigin, skillContentHash, skillFileHashes } from './origin'

import type { DiscoveredSkill } from './discover'
import type { SkillOrigin } from './origin'
import type { Inspected } from './update-inspect'

/** What an origin says once `upstream` is stored, at `commitSha`. */
export const originAt = (
  origin: SkillOrigin,
  upstream: DiscoveredSkill,
  commitSha: string | null,
  installedEtags: Record<string, string>,
) => ({
  ...origin,
  linkedWithEdits: false,
  commitSha: commitSha ?? origin.commitSha,
  contentHash: skillContentHash(upstream.files),
  fileHashes: skillFileHashes(upstream.files),
  installedEtags,
  installedAt: new Date(),
})

async function storesUpstream({ origin, upstream, current }: Inspected): Promise<boolean> {
  const files = [...(upstream?.files ?? [])].map(
    ([path, data]) => [skillObjectKeyForName(origin.name, path), data] as const,
  )

  if (files.length !== Object.keys(current).length || files.some(([key]) => !current[key]))
    return false
  try {
    const s3 = requireSkillsStore(origin.scope)

    for (const [key, data] of files) {
      const stored = await s3.getObjectBody(skillObjectKey(origin.scope, key), {
        ifMatch: current[key]!,
        maxBytes: data.byteLength,
      })

      if (Buffer.compare(stored, data) !== 0) return false
    }

    return true
  } catch {
    return false
  }
}

/**
 * An update an administrator approved is written after the request that made it ended, so its
 * origin still names the old version. When the stored files are the upstream ones, byte for
 * byte, records that and reports the skill as up to date.
 */
export async function settleApplied(entry: Inspected): Promise<boolean> {
  const { report, origin, upstream, current } = entry

  if (!upstream || !(await storesUpstream(entry))) return false
  if (!(await advanceSkillOrigin(origin, originAt(origin, upstream, report.latestCommit, current))))
    return false
  Object.assign(report, {
    status: 'up_to_date',
    installedCommit: report.latestCommit,
    edited: false,
    edits: [],
    executables: [],
    changes: { added: [], changed: [], removed: [] },
  })

  return true
}
