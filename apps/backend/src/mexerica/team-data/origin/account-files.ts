// The files a deleted account kept: its own skills in each team, and what it sent or received.
// The stored files go first, and the rows that lead to them only once every one is gone.
import { rm } from 'node:fs/promises'

import { getSkillsStore, isSkillsS3Configured } from '@/lib/agent/skill-store/skills-s3'
import { getScopeCacheDir } from '@/lib/agent/skill-store/sync'
import { getStorageProvider } from '@/lib/storage'
import { fileTransferItems } from '@/models'

import { countSteps, idsOf, runSteps, sameId, collection } from './steps'

import type { Step } from './steps'
import type { Domain, Target } from './types'
import type { ObjectId } from 'mongodb'

/** A team's skill keeps its history, without who made or changed it. */
const ACTORS = [
  ['skill_events', 'actorUserId'],
  ['skill_origins', 'installedByUserId'],
  ['skill_records', 'createdByUserId'],
  ['skill_records', 'updatedByUserId'],
  ['skill_records', 'deletedByUserId'],
] as const

const inTheirScope = ({ id }: Target) => new RegExp(`^teams/[^/]+/users/${id}(?:/|$)`, 'i')

const transfers = ({ id }: Target) =>
  idsOf('file_transfer_groups', { userId: sameId(id) }) as Promise<ObjectId[]>

async function steps(target: Target): Promise<Step[]> {
  const scope = inTheirScope(target)

  return [
    ...['skill_events', 'skill_records'].map((name) => ({ collection: name, filter: { scope } })),
    ...['skill_name_claims', 'skill_origins'].map((name) => ({
      collection: name,
      filter: { _id: scope },
    })),
    { collection: 'file_transfer_items', filter: { groupId: { $in: await transfers(target) } } },
    { collection: 'file_transfer_groups', filter: { userId: sameId(target.id) } },
  ]
}

async function left(target: Target) {
  const counts = await countSteps(await steps(target))

  for (const [name, field] of ACTORS)
    counts[name] =
      (counts[name] ?? 0) + (await collection(name).countDocuments({ [field]: sameId(target.id) }))

  return counts
}

async function deleteSkills({ id }: Target) {
  if (!isSkillsS3Configured()) return
  const store = getSkillsStore()

  for (const team of await store.listCommonPrefixes('teams/')) {
    const scope = `${team}users/${id}`

    for (const { key } of await store.listUnderPrefix(`${scope}/`)) await store.deleteObject(key)
    await rm(getScopeCacheDir(scope), { recursive: true, force: true })
  }
}

async function deleteTransfers(target: Target) {
  const items = await fileTransferItems()
    .find({ groupId: { $in: await transfers(target) } })
    .toArray()

  if (!items.length) return
  const store = getStorageProvider()

  for (const { bucket, region, objectKey: key, multipart } of items) {
    if (multipart) await store.abortParts?.({ bucket, region, key }, multipart.uploadId)
    await store.deleteObject({ bucket, region, key })
  }
}

export const accountFiles: Domain = {
  name: 'account-files',
  kind: 'account',
  collections: [
    'file_transfer_groups',
    'file_transfer_items',
    'skill_events',
    'skill_name_claims',
    'skill_origins',
    'skill_records',
  ],
  discover: async (target) => ({ counts: await left(target) }),
  effects: (target) => [
    {
      key: `files:${target.id}`,
      run: async () => {
        await deleteSkills(target)
        await deleteTransfers(target)

        return true
      },
    },
  ],
  async erase(target, _manifest, session) {
    await runSteps(await steps(target), session)
    for (const [name, field] of ACTORS)
      await collection(name).updateMany(
        { [field]: sameId(target.id) },
        { $set: { [field]: null } },
        { session },
      )
  },
  residue: left,
  // A file sent since has its own object to delete first.
  stale: async (target, manifest) =>
    (await transfers(target)).length > (manifest.counts.file_transfer_groups ?? 0),
}
