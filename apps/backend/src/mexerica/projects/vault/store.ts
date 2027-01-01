// Which of their own Vault items each person lets a project use (MEP-2945): ids of `vault_items`, never
// a name, a value or a key. No row means none. A row with no list is someone who was already in the
// project when this began: their items go on as before until they choose.
import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { canSeeProject } from '../access'
import { projects } from '../store'

import type { ProjectDoc } from '../schema'

export type VaultOwner = { teamId: string; projectId: string; userId: string }

type VaultChoice = VaultOwner & {
  _id: string
  /** Absent: as before. Empty: none. */
  items?: string[]
  at: Date
  /** As before, in a project nobody else saw. */
  alone?: true
  /** Others came to see that project, so its person's items stopped until they choose. */
  opened?: true
}

/** When the people already in each project were written down. */
type Beginning = { _id: 'vault_choices'; at: Date; done?: true }

export const vaultChoices = () => db().collection<VaultChoice>('mexerica_project_vault_choices')
const beginnings = () => db().collection<Beginning>('mexerica_project_beginnings')

const OPENED = { items: [] as string[], opened: true as const }

const idOf = ({ teamId, projectId, userId }: VaultOwner) =>
  createHash('sha256').update([teamId, projectId, userId].join('\0')).digest('hex')

async function joinedAt(teamId: string): Promise<Map<string, Date>> {
  const team = await teams().findOne({ _id: new ObjectId(teamId), deletedAt: { $exists: false } })

  return new Map(
    (team?.members ?? [])
      .filter((member) => !member.deletedAt)
      .map((member) => [member.userId.toHexString(), member.joinedAt]),
  )
}

/** The rows that stand, by person: one who left the team or the project starts over with none. */
export async function choicesOf(
  project: ProjectDoc,
  userIds: string[],
): Promise<Map<string, VaultChoice>> {
  const rows = await vaultChoices()
    .find({ teamId: project.teamId, projectId: project._id, userId: { $in: userIds } })
    .toArray()

  if (rows.length === 0) return new Map()
  const joined = await joinedAt(project.teamId)

  return new Map(
    rows
      .map((row) => (row.alone && project.visibility !== 'private' ? { ...row, ...OPENED } : row))
      .filter((row) => {
        const since = joined.get(row.userId)

        return since !== undefined && since <= row.at && canSeeProject(project, row.userId)
      })
      .map((row) => [row.userId, row]),
  )
}

export async function chooseVaultItems(owner: VaultOwner, items: string[]): Promise<void> {
  await vaultChoices().replaceOne(
    { _id: idOf(owner) },
    { ...owner, items, at: new Date() },
    { upsert: true },
  )
}

/** After a change to who sees the project. What fails here is caught again at each reading. */
export async function keepVaultOfViewers(project: ProjectDoc): Promise<void> {
  if (project.visibility !== 'private')
    await vaultChoices().updateMany(
      { teamId: project.teamId, projectId: project._id, alone: true },
      { $set: OPENED, $unset: { alone: '' } },
    )
  if (project.visibility === 'team') return
  await vaultChoices().deleteMany({
    teamId: project.teamId,
    projectId: project._id,
    userId: {
      $nin: [project.createdBy, ...(project.visibility === 'members' ? project.memberIds : [])],
    },
  })
}

export async function removeProjectVault(teamId: string, projectId: string): Promise<void> {
  await vaultChoices().deleteMany({ teamId, projectId })
}

/**
 * Once per server: whoever sees a project that already exists goes on as before. Interrupted, it goes
 * on at the next start from the same moment: a project made or changed since then, whoever joined
 * since, and a choice made meanwhile are left alone.
 */
export async function beginVaultChoices(): Promise<void> {
  await vaultChoices().createIndex({ teamId: 1, projectId: 1, userId: 1 })
  await beginnings().updateOne(
    { _id: 'vault_choices' },
    { $setOnInsert: { at: new Date() } },
    { upsert: true },
  )
  const beginning = await beginnings().findOne({ _id: 'vault_choices' })

  if (!beginning || beginning.done) return
  const { at } = beginning
  const members = new Map<string, string[]>()

  for await (const project of projects().find({
    createdAt: { $lte: at },
    updatedAt: { $lte: at },
  })) {
    const { teamId, _id: projectId } = project
    const alone = project.visibility === 'private' ? { alone: true as const } : {}
    const team =
      members.get(teamId) ??
      [...(await joinedAt(teamId))].flatMap(([id, since]) => (since <= at ? [id] : []))

    members.set(teamId, team)
    const writes = team
      .filter((userId) => canSeeProject(project, userId))
      .map((userId) => {
        const owner = { teamId, projectId, userId }

        return {
          updateOne: {
            filter: { _id: idOf(owner) },
            update: { $setOnInsert: { ...owner, ...alone, at } },
            upsert: true,
          },
        }
      })

    if (writes.length > 0) await vaultChoices().bulkWrite(writes, { ordered: false })
  }
  await beginnings().updateOne({ _id: 'vault_choices' }, { $set: { done: true } })
}
