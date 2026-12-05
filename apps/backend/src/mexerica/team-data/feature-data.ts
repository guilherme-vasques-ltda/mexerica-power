// What bot storage, transcription, chat settings and skill packs keep, for the registry (MEP-183).
import { db } from '@/lib/db'

import { sweepSkillNotices } from '../live-teams'
import { deleteAllVoiceKeys } from '../voice/key-store'

import { escape, sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const collection = (name: string) =>
  db().collection<{ _id: string } & Record<string, unknown>>(name)

/** A skill scope's own id prefix: the team's (`teams/<team>`) or one person's in any team. */
const teamScope = (teamId: string) => new RegExp(`^teams/${escape(teamId)}[/|]`, 'i')
const personScope = (userId: string) => new RegExp(`^teams/[^/|]+/users/${escape(userId)}[/|]`)

const storage = (name: 'files' | 'spaces' | 'connections' | 'connection_heads') =>
  collection(`mexerica_storage_${name}`)
const STORAGE_FIRST = 'Bot storage removes these bytes, or hands them over, first'

/**
 * A stored file goes with its bytes, which only bot storage can remove from where they are; until
 * it does, the team's erasure stays pending and nothing of its storage goes, not even the bucket
 * secret the bytes need. The spaces and the team's buckets go once no file is left.
 */
async function eraseTeamStorage(teamId: string) {
  if (await storage('files').findOne({ teamId: sameTeam(teamId) }, { projection: { _id: 1 } })) {
    throw new Error(`A team's stored files are left. ${STORAGE_FIRST}`)
  }
  const buckets = (
    await storage('connections')
      .find({ teamId: sameTeam(teamId) }, { projection: { _id: 1 } })
      .toArray()
  ).map((row) => row._id)

  if (
    await storage('connection_heads').findOne(
      { connectionId: { $in: buckets }, teamId: { $not: sameTeam(teamId) } },
      { projection: { _id: 1 } },
    )
  )
    throw new Error(`Another team still points at this team's bucket. ${STORAGE_FIRST}`)
  await storage('spaces').deleteMany({ teamId: sameTeam(teamId) })
  await storage('connection_heads').deleteMany({ teamId: sameTeam(teamId) })
  await storage('connections').deleteMany({ teamId: sameTeam(teamId) })
}

/**
 * A person's buckets go once nothing of theirs is left in a team's storage: no space they pay for,
 * no file that names them as its author, and no space or file that needs one of their buckets.
 */
async function eraseAccountStorage(userId: string) {
  const buckets = (
    await storage('connections')
      .find({ userId }, { projection: { _id: 1 } })
      .toArray()
  ).map((row) => row._id)
  const left =
    (await storage('spaces').findOne(
      { $or: [{ payerUserId: userId }, { 'location.connectionId': { $in: buckets } }] },
      { projection: { _id: 1 } },
    )) ??
    (await storage('files').findOne(
      { $or: [{ 'createdBy.userId': userId }, { 'location.connectionId': { $in: buckets } }] },
      { projection: { _id: 1 } },
    )) ??
    (await storage('connection_heads').findOne(
      { connectionId: { $in: buckets }, userId: { $ne: userId } },
      { projection: { _id: 1 } },
    ))

  if (left) throw new Error(`A team's storage still holds this person's data. ${STORAGE_FIRST}`)
  await storage('connection_heads').deleteMany({ userId })
  await storage('connections').deleteMany({ userId })
}

/** A space nothing is kept in goes; one that changed since it was read stays for the next pass. */
async function dropEmptySpaces(filter: Record<string, unknown>) {
  const spaces = await storage('spaces')
    .find(filter, { projection: { _id: 1, revision: 1 } })
    .toArray()

  for (const space of spaces) {
    if (await storage('files').findOne({ spaceId: space._id }, { projection: { _id: 1 } })) continue
    await storage('spaces').deleteOne({ _id: space._id, revision: space.revision ?? null })
  }
}

/**
 * Takes up what a storage write already running when a receipt was given left behind: a bucket
 * test that ended late, a first use that made a space, an upload that counted its bytes. Rows
 * that bytes still need stay, and the pass reports them.
 */
async function sweepErasedStorage() {
  const [authors, payers, owners, counted, spaceTeams, bucketTeams] = await Promise.all([
    storage('files').distinct('createdBy.userId'),
    storage('spaces').distinct('payerUserId'),
    storage('connections').distinct('userId'),
    storage('connection_heads').distinct('userId'),
    storage('spaces').distinct('teamId'),
    storage('connections').distinct('teamId'),
  ])
  const users = [...new Set([...authors, ...payers, ...owners, ...counted, ...(await usageIds())])]
  const teamIds = [...new Set([...spaceTeams, ...bucketTeams])]
  const receipts = await db()
    .collection<{ _id: string }>('mexerica_data_erasures')
    .find(
      {
        _id: { $in: [...users.map((id) => `account:${id}`), ...teamIds.map((id) => `team:${id}`)] },
        erasedAt: { $exists: true },
      },
      { projection: { _id: 1 } },
    )
    .toArray()
  let held = 0

  for (const { _id } of receipts) {
    const [kind, id] = [_id.slice(0, _id.indexOf(':')), _id.slice(_id.indexOf(':') + 1)]

    try {
      if (kind === 'account') {
        await dropEmptySpaces({ payerUserId: id })
        await eraseAccountStorage(id)
        await collection('mexerica_storage_usage').deleteOne({ _id: id })
      } else {
        await dropEmptySpaces({ teamId: sameTeam(id) })
        await eraseTeamStorage(id)
      }
    } catch {
      held++
    }
  }
  if (held) throw new Error(`Storage left after ${held} receipts. ${STORAGE_FIRST}`)
}

const usageIds = async () =>
  (
    await collection('mexerica_storage_usage')
      .find({}, { projection: { _id: 1 } })
      .toArray()
  ).map((row) => row._id)

const PERSONAL = 'A personal record of use, not of the team'
const PUBLIC_PACK = 'It holds only a public pack id and what its source repository showed'

export const FEATURE_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_transcription_keys',
    holds: "Each person's sealed transcription keys",
    exported: false,
    why: 'A key is a secret, and it belongs to the person, not the team',
    eraseAccount: deleteAllVoiceKeys,
  },
  {
    collection: 'mexerica_transcription_usage',
    holds: 'Minutes of transcription each person used per month',
    exported: false,
    why: PERSONAL,
    eraseAccount: (userId) => collection('mexerica_transcription_usage').deleteMany({ userId }),
  },
  {
    collection: 'mexerica_transcription_quotas',
    holds: "Each person's transcription limit",
    exported: false,
    why: PERSONAL,
    eraseAccount: (userId) =>
      collection('mexerica_transcription_quotas').deleteOne({ _id: userId }),
  },
  {
    collection: 'mexerica_storage_files',
    holds: 'The names, folders and object keys of files kept by bots',
    exported: false,
    why: 'Files are not part of the team ZIP',
    eraseTeam: eraseTeamStorage,
    eraseAccount: eraseAccountStorage,
  },
  {
    collection: 'mexerica_storage_spaces',
    holds: "Each bot's, group's and team's storage space and who pays for it",
    exported: false,
    why: 'Files are not part of the team ZIP',
    eraseTeam: eraseTeamStorage,
    eraseAccount: eraseAccountStorage,
    sweep: sweepErasedStorage,
  },
  {
    collection: 'mexerica_storage_connections',
    holds: "A person's or team's own bucket, with its sealed secret",
    exported: false,
    why: 'A bucket secret is a credential',
    eraseTeam: eraseTeamStorage,
    eraseAccount: eraseAccountStorage,
    sweep: sweepErasedStorage,
  },
  {
    collection: 'mexerica_storage_connection_heads',
    holds: "Which of a person's or team's buckets new files go to",
    exported: false,
    why: 'A bucket secret is a credential',
    eraseTeam: eraseTeamStorage,
    eraseAccount: eraseAccountStorage,
    sweep: sweepErasedStorage,
  },
  {
    collection: 'mexerica_storage_alerts',
    holds: 'When the operator was last told the shared storage is filling up',
    exported: false,
    why: "The operator's own record",
    keptBecause: 'It holds one time for the whole server, and nothing of a team or a person',
  },
  {
    collection: 'mexerica_storage_usage',
    holds: 'Bytes each person pays for',
    exported: false,
    why: PERSONAL,
    // A space or file still on the person's count would write it back, so those go first.
    eraseAccount: async (userId) => {
      await eraseAccountStorage(userId)
      await collection('mexerica_storage_usage').deleteOne({ _id: userId })
    },
    sweep: sweepErasedStorage,
  },
  {
    collection: 'mexerica_storage_quotas',
    holds: "Each person's storage limit",
    exported: false,
    why: PERSONAL,
    eraseAccount: (userId) => collection('mexerica_storage_quotas').deleteOne({ _id: userId }),
  },
  {
    collection: 'mexerica_chat_setting_proposals',
    holds: 'Setting changes a bot proposed in a chat, and who decided them',
    exported: false,
    why: 'A short-lived request in a conversation',
    eraseTeam: (teamId) =>
      collection('mexerica_chat_setting_proposals').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: async (userId) => {
      await collection('mexerica_chat_setting_proposals').deleteMany({ forUserId: userId })
      await collection('mexerica_chat_setting_proposals').updateMany(
        { decidedBy: userId },
        { $unset: { decidedBy: '' } },
      )
    },
  },
  {
    collection: 'mexerica_skill_pack_installs',
    holds: 'Which skill pack and commit each installed skill came from',
    exported: false,
    why: 'Skills travel in the ZIP without their pack record',
    eraseTeam: (teamId) =>
      collection('mexerica_skill_pack_installs').deleteMany({ _id: teamScope(teamId) }),
    eraseAccount: (userId) =>
      collection('mexerica_skill_pack_installs').deleteMany({ _id: personScope(userId) }),
  },
  {
    collection: 'mexerica_skill_pack_updates',
    holds: 'Pack updates waiting for a team or a person, and who saw them',
    exported: false,
    why: 'A notice of this server',
    eraseTeam: (teamId) =>
      collection('mexerica_skill_pack_updates').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: async (userId) => {
      await collection('mexerica_skill_pack_updates').deleteMany({ _id: personScope(userId) })
      await collection('mexerica_skill_pack_updates').updateMany(
        { $or: [{ userIds: userId }, { seenBy: userId }] },
        { $pull: { userIds: userId, seenBy: userId } } as never,
      )
    },
    sweep: sweepSkillNotices,
  },
  {
    collection: 'mexerica_skill_pack_reviews',
    holds: 'A pack install or update a person is reviewing',
    exported: false,
    why: 'A short-lived request',
    expiresWithin: '30 minutes',
  },
  {
    collection: 'mexerica_skill_pack_locks',
    holds: 'Which skills a pack write holds',
    exported: false,
    why: 'A short-lived lock',
    expiresWithin: 'its lease, 10 minutes',
  },
  {
    collection: 'mexerica_skill_pack_commits',
    holds: 'Which commits of each pack were offered',
    exported: false,
    why: 'A record of this server, not of a team',
    keptBecause: PUBLIC_PACK,
  },
  {
    collection: 'mexerica_skill_pack_checks',
    holds: "When each pack's source was last checked",
    exported: false,
    why: 'A record of this server, not of a team',
    keptBecause: PUBLIC_PACK,
  },
]
