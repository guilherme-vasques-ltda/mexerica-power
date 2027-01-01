// The Vault items a person lets everyone who sees a project use (MEP-3041). It opens nothing by itself:
// the item still has to be shared with the computer. Everyone behind the turn has to be let in.
import { createHash } from 'node:crypto'

import { canSeeProject } from '../access'

import { joinedAt, vaultChoices } from './store'

import type { ProjectDoc } from '../schema'
import type { SharedItem } from './store'

export type Audience = { team: boolean; people: string[]; version: string }

/** Who sees the project now: what its owner says yes to, as the page showed it. */
export async function audienceOf(project: ProjectDoc): Promise<Audience> {
  const team = project.visibility === 'team'
  const people = [...(await joinedAt(project.teamId)).keys()]
    .filter((id) => canSeeProject(project, id))
    .sort((a, b) => a.localeCompare(b, 'en'))
  const version = createHash('sha256')
    .update(JSON.stringify(team ? ['team'] : people))
    .digest('hex')

  return { team, people, version }
}

type Standing = SharedItem & { owner: string; reaches: (userId: string) => boolean }

/** What is shared in a project and still stands, with whom each reaches now. */
export async function sharedIn(project: ProjectDoc): Promise<Standing[]> {
  const [rows, joined] = await Promise.all([
    vaultChoices()
      .find({ teamId: project.teamId, projectId: project._id, 'shared.0': { $exists: true } })
      .toArray(),
    joinedAt(project.teamId),
  ])
  const inside = (userId: string, at: Date) => {
    const since = joined.get(userId)

    return since !== undefined && since <= at && canSeeProject(project, userId)
  }

  return rows.flatMap(({ userId: owner, shared = [] }) =>
    shared
      .filter(({ at }) => inside(owner, at))
      .map((one) => ({
        ...one,
        owner,
        reaches: (userId: string) =>
          one.with
            ? one.with.includes(userId) && inside(userId, one.at)
            : joined.has(userId) && canSeeProject(project, userId),
      })),
  )
}
