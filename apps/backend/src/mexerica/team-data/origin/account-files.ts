// The files a deleted account kept: its own skills in each team, and what it sent or received.
// The stored files go first, and the rows that lead to them only once every one is gone.
import { rm } from 'node:fs/promises'

import { ObjectId } from 'mongodb'

import { getSkillsStore, isSkillsS3Configured } from '@/lib/agent/skill-store/skills-s3'
import { getScopeCacheDir } from '@/lib/agent/skill-store/sync'
import { getStorageProvider } from '@/lib/storage'
import { fileTransferItems } from '@/models'

import { countSteps, idsOf, runSteps, sameId, collection } from './steps'

import type { Step } from './steps'
import type { Domain, Manifest, Target } from './types'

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

/** Only the transfers whose files the effect deleted. */
const saved = (manifest: Manifest) =>
  (manifest.refs?.groups ?? []).map((ref) => ObjectId.createFromHexString(ref.id!))

function steps(target: Target, groups: ObjectId[]): Step[] {
  const scope = inTheirScope(target)

  return [
    ...['skill_events', 'skill_records'].map((name) => ({ collection: name, filter: { scope } })),
    ...['skill_name_claims', 'skill_origins'].map((name) => ({
      collection: name,
      filter: { _id: scope },
    })),
    { collection: 'file_transfer_items', filter: { groupId: { $in: groups } } },
    { collection: 'file_transfer_groups', filter: { _id: { $in: groups } } },
  ]
}

async function left(target: Target) {
  const counts = await countSteps(steps(target, await transfers(target)))

  for (const [name, field] of ACTORS)
    counts[name] =
      (counts[name] ?? 0) + (await collection(name).countDocuments({ [field]: sameId(target.id) }))

  return counts
}

async function deleteSkills(target: Target) {
  const { id } = target

  if (!isSkillsS3Configured()) {
    if (await collection('skill_records').countDocuments({ scope: inTheirScope(target) }))
      throw new Error('The skills store is not configured')

    return
  }
  const store = getSkillsStore()

  for (const team of await store.listCommonPrefixes('teams/')) {
    const scope = `${team}users/${id}`

    for (const { key } of await store.listUnderPrefix(`${scope}/`)) await store.deleteObject(key)
    await rm(getScopeCacheDir(scope), { recursive: true, force: true })
  }
}

async function deleteTransfers(groups: ObjectId[]) {
  const items = await fileTransferItems()
    .find({ groupId: { $in: groups } })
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
  discover: async (target) => ({
    counts: await left(target),
    refs: { groups: (await transfers(target)).map((id) => ({ id: id.toHexString() })) },
  }),
  effects: (target, manifest) => [
    {
      key: `files:${target.id}`,
      run: async () => {
        await deleteSkills(target)
        await deleteTransfers(saved(manifest))

        return true
      },
    },
  ],
  async erase(target, manifest, session) {
    await runSteps(steps(target, saved(manifest)), session)
    for (const [name, field] of ACTORS)
      await collection(name).updateMany(
        { [field]: sameId(target.id) },
        { $set: { [field]: null } },
        { session },
      )
  },
  residue: left,
  // A file sent since has its own object to delete first.
  stale: async (target, manifest) => {
    const known = new Set((manifest.refs?.groups ?? []).map((ref) => ref.id))

    return (await transfers(target)).some((id) => !known.has(id.toHexString()))
  },
}
