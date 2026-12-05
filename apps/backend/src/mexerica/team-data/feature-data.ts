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

const storage = (name: 'files' | 'spaces' | 'connections' | 'connection_heads' | 'deletions') =>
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
  // A bot's open requests to delete files name the team's spaces, so they go first.
  const spaces = await storage('spaces')
    .find({ teamId: sameTeam(teamId) }, { projection: { _id: 1 } })
    .toArray()

  await storage('deletions').deleteMany({ spaceId: { $in: spaces.map((space) => space._id) } })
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
  const theirs = { $or: [{ payerUserId: userId }, { 'location.connectionId': { $in: buckets } }] }
  const spaces = await storage('spaces')
    .find(theirs, { projection: { _id: 1 } })
    .toArray()

  // A bot's reason may name the person, and the request outlives a space handed to someone else.
  // One write per request: the reason never stays once the fields that find it are gone.
  await storage('deletions').updateMany(
    {
      $or: [
        { spaceId: { $in: spaces.map((space) => space._id) } },
        { payerUserId: userId },
        { connectionId: { $in: buckets } },
      ],
    },
    [
      {
        $set: {
          reason: '',
          payerUserId: { $cond: [{ $eq: ['$payerUserId', userId] }, '$$REMOVE', '$payerUserId'] },
          connectionId: {
            $cond: [{ $in: ['$connectionId', buckets] }, '$$REMOVE', '$connectionId'],
          },
        },
      },
    ],
  )
  const left =
    (await storage('spaces').findOne(theirs, { projection: { _id: 1 } })) ??
    (await storage('files').findOne(
      { $or: [{ 'createdBy.userId': userId }, { 'location.connectionId': { $in: buckets } }] },
      { projection: { _id: 1 } },
    ))

  if (left) throw new Error(`A team's storage still holds this person's data. ${STORAGE_FIRST}`)
  await storage('connection_heads').deleteMany({ userId })
  await storage('connections').deleteMany({ userId })
}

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
    collection: 'mexerica_transcription_jobs',
    holds: 'Audio and video waiting to be transcribed, with the chat sealed',
    exported: false,
    why: 'A short-lived work queue, not data of the team',
    eraseTeam: (teamId) => collection('mexerica_transcription_jobs').deleteMany({ teamId }),
    eraseAccount: (userId) =>
      collection('mexerica_transcription_jobs').deleteMany({ ownerId: userId }),
    expiresWithin: '2 hours',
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
  },
  {
    collection: 'mexerica_storage_connections',
    holds: "A person's or team's own bucket, with its sealed secret",
    exported: false,
    why: 'A bucket secret is a credential',
    eraseTeam: eraseTeamStorage,
    eraseAccount: eraseAccountStorage,
  },
  {
    collection: 'mexerica_storage_connection_heads',
    holds: "Which of a person's buckets a team's storage writes to now",
    exported: false,
    why: 'It points at a bucket whose secret is a credential',
    eraseTeam: eraseTeamStorage,
    eraseAccount: eraseAccountStorage,
  },
  {
    collection: 'mexerica_storage_alerts',
    holds: 'When the operator was last warned about storage use',
    exported: false,
    why: 'A record of this server, not of a team',
    keptBecause: 'It holds only one date',
  },
  {
    collection: 'mexerica_storage_deletions',
    holds: "A bot's requests to delete files for good, with the bot's reason",
    exported: false,
    why: 'A short-lived request',
    // One already confirmed still has its files, which hold the team's erasure.
    eraseTeam: eraseTeamStorage,
    eraseAccount: eraseAccountStorage,
    expiresWithin: '1 day',
  },
  {
    collection: 'mexerica_storage_transfer_sweeps',
    holds: 'Which file transfer batches were already copied into a bot space',
    exported: false,
    why: 'A record of this server, not of a team',
    keptBecause: 'It holds only a batch id and dates',
    expiresWithin: '2 days',
  },
  {
    collection: 'mexerica_storage_usage',
    holds: 'Bytes each person pays for',
    exported: false,
    why: PERSONAL,
    eraseAccount: (userId) => collection('mexerica_storage_usage').deleteOne({ _id: userId }),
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
  {
    collection: 'mexerica_device_app_cards',
    holds: "Requests a bot made to change a device app or read a location, and the person's answer",
    exported: false,
    why: 'A short-lived request',
    eraseTeam: (teamId) =>
      collection('mexerica_device_app_cards').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => collection('mexerica_device_app_cards').deleteMany({ userId }),
    expiresWithin: '10 minutes after the request expires',
  },
  {
    collection: 'mexerica_device_app_grants',
    holds: 'What each person allowed each bot on each of their devices',
    exported: false,
    why: 'Permissions on a device are not migrated',
    eraseTeam: (teamId) =>
      collection('mexerica_device_app_grants').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => collection('mexerica_device_app_grants').deleteMany({ userId }),
  },
  {
    collection: 'mexerica_device_app_human_turns',
    holds: "Which message started a person's newest turn in a conversation",
    exported: false,
    why: 'A short-lived mark',
    eraseAccount: (userId) => collection('mexerica_device_app_human_turns').deleteMany({ userId }),
    expiresWithin: '1 day',
  },
]
