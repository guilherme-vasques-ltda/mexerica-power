// Commits this server downloaded itself from a pack's official source, at the
// default branch's head. GitHub serves a commit pushed to any fork under the
// official repository's name too, so an install or update names only these.
import { db } from '@/lib/db'

import type { SkillPackSource } from './sources'

type OfferedCommit = { _id: string; packId: string; sha: string; offeredAt: Date }

const offeredCommits = () => db().collection<OfferedCommit>('mexerica_skill_pack_commits')
const offeredId = (pack: SkillPackSource, sha: string) => `${pack.id}@${sha}`

export const offered = {
  record: async (pack: SkillPackSource, sha: string) => {
    await offeredCommits().updateOne(
      { _id: offeredId(pack, sha) },
      { $setOnInsert: { packId: pack.id, sha, offeredAt: new Date() } },
      { upsert: true },
    )
  },
  has: async (pack: SkillPackSource, sha: string) =>
    (await offeredCommits().countDocuments({ _id: offeredId(pack, sha) }, { limit: 1 })) > 0,
}
