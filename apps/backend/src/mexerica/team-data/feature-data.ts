// What bot storage, transcription, chat settings and skill packs keep, for the registry (MEP-183).
import { db } from '@/lib/db'

import { sweepSkillNotices } from '../live-teams'
import { dropGoneBotTools } from '../transcription/bot-tools'
import { deleteAllVoiceKeys } from '../voice/key-store'

import { METERING_TEAM_DATA } from './metering-data'
import { ORIGIN_TEAM_DATA } from './origin/registry-data'
import { PUBLIC_BOTS_TEAM_DATA } from './public-bots-data'
import { escape, sameTeam, sweepErasedAccountRows } from './sign-in-erasure'
import { eraseAccountStorage, eraseTeamStorage, sweepErasedStorage } from './storage-data'

import type { TeamDataEntry } from './registry'

const collection = (name: string) =>
  db().collection<{ _id: string } & Record<string, unknown>>(name)

/** A skill scope's own id prefix: the team's (`teams/<team>`) or one person's in any team. */
const teamScope = (teamId: string) => new RegExp(`^teams/${escape(teamId)}[/|]`, 'i')
const personScope = (userId: string) => new RegExp(`^teams/[^/|]+/users/${escape(userId)}[/|]`)

const PERSONAL = 'A personal record of use, not of the team'
/** A file that ends as its account is erased, or a limit set later, can write after the receipt. */
const sweepErasedMinutes = sweepErasedAccountRows([
  ['mexerica_transcription_usage', 'userId'],
  ['mexerica_transcription_ledger', 'userId'],
  ['mexerica_transcription_quotas', '_id'],
])
const PUBLIC_PACK = 'It holds only a public pack id and what its source repository showed'

export const FEATURE_TEAM_DATA: TeamDataEntry[] = [
  ...ORIGIN_TEAM_DATA,
  {
    collection: 'mexerica_channel_router_usage',
    holds: 'Who-answers classifications in team chats: counts and cost, never the posts',
    exported: false,
    why: 'Usage record of the source server',
    eraseTeam: (teamId) =>
      collection('mexerica_channel_router_usage').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => collection('mexerica_channel_router_usage').deleteMany({ userId }),
  },
  {
    collection: 'mexerica_channel_router_counters',
    holds: "The server's estimated spend on who-answers classifications per day",
    exported: false,
    why: 'Rate limit state',
    expiresWithin: '2 days',
  },
  {
    collection: 'mexerica_transcription_keys',
    holds: "Each person's sealed transcription keys",
    exported: false,
    why: 'A key is a secret, and it belongs to the person, not the team',
    eraseAccount: deleteAllVoiceKeys,
  },
  {
    collection: 'mexerica_transcription_usage',
    holds: 'Transcription minutes and translation characters each person used per month',
    exported: false,
    why: PERSONAL,
    eraseAccount: (userId) => collection('mexerica_transcription_usage').deleteMany({ userId }),
    sweep: sweepErasedMinutes,
  },
  {
    collection: 'mexerica_transcription_quotas',
    holds: "Each person's transcription and translation limits",
    exported: false,
    why: PERSONAL,
    eraseAccount: (userId) =>
      collection('mexerica_transcription_quotas').deleteOne({ _id: userId }),
    sweep: sweepErasedMinutes,
  },
  {
    collection: 'mexerica_transcription_ledger',
    holds: 'Managed transcription minutes and translation characters past the free ones, per month',
    exported: false,
    why: PERSONAL,
    eraseAccount: (userId) => collection('mexerica_transcription_ledger').deleteMany({ userId }),
    sweep: sweepErasedMinutes,
  },
  {
    collection: 'mexerica_transcription_alerts',
    holds: 'When the operator was last warned about managed transcription minutes',
    exported: false,
    why: 'A record of this server, not of a team',
    keptBecause: 'It holds only one date',
  },
  {
    collection: 'mexerica_transcription_jobs',
    holds: 'Audio and video waiting to be transcribed, with the chat sealed',
    exported: false,
    why: 'A short-lived work queue, not data of the team',
    eraseTeam: (teamId) =>
      collection('mexerica_transcription_jobs').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) =>
      collection('mexerica_transcription_jobs').deleteMany({ ownerId: userId }),
    expiresWithin: '2 hours',
  },
  {
    collection: 'mexerica_transcription_bot_tools',
    holds: "Whether each bot's owner turned on its transcription and translation tools",
    exported: false,
    why: 'A choice of the bot owner, and bots are not migrated',
    eraseTeam: (teamId) =>
      collection('mexerica_transcription_bot_tools').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) =>
      collection('mexerica_transcription_bot_tools').deleteMany({ ownerId: userId }),
    sweep: dropGoneBotTools,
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
    holds: 'When the operator was last warned about storage use',
    exported: false,
    why: 'A record of this server, not of a team',
    keptBecause: 'It holds only one date',
  },
  ...PUBLIC_BOTS_TEAM_DATA,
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
    collection: 'mexerica_storage_moves',
    holds: "A person's moves of their files to another place, with counts of what moved",
    exported: false,
    why: 'A record of this server, not of a team',
    // A move's rows name old copies and copies on their way, which hold the erasure until gone.
    eraseTeam: eraseTeamStorage,
    eraseAccount: eraseAccountStorage,
    sweep: sweepErasedStorage,
    expiresWithin: '30 days after it ends',
  },
  {
    collection: 'mexerica_storage_move_items',
    holds: 'Each file of a move: where its old copy is and why it did not move',
    exported: false,
    why: 'A record of this server, not of a team',
    eraseTeam: eraseTeamStorage,
    eraseAccount: eraseAccountStorage,
    sweep: sweepErasedStorage,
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
  {
    collection: 'mexerica_connection_share_requests',
    holds: "A member's own connection offered to the team, until an administrator decides",
    exported: false,
    why: 'A short-lived request',
    eraseTeam: (teamId) =>
      collection('mexerica_connection_share_requests').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) =>
      collection('mexerica_connection_share_requests').deleteMany({
        requestedBy: sameTeam(userId),
      }),
  },
  ...METERING_TEAM_DATA,
  {
    collection: 'mexerica_private_rooms',
    holds:
      "Each private room's metadata and the room key wrapped for the owner's devices; the server never holds the key or any text",
    exported: false,
    why: 'A room key wrapped for a device is a credential of that device',
    eraseTeam: async (teamId) => {
      const rooms = await collection('mexerica_private_rooms')
        .find({ teamId: sameTeam(teamId) }, { projection: { roomId: 1 } })
        .toArray()

      if (rooms.length)
        await collection('mexerica_private_packets').deleteMany({
          roomId: { $in: rooms.map((room) => room.roomId) },
        })
      await collection('mexerica_private_rooms').deleteMany({ teamId: sameTeam(teamId) })
    },
    eraseAccount: async (userId) => {
      const rooms = await collection('mexerica_private_rooms')
        .find({ ownerId: userId }, { projection: { roomId: 1 } })
        .toArray()

      if (rooms.length)
        await collection('mexerica_private_packets').deleteMany({
          roomId: { $in: rooms.map((room) => room.roomId) },
        })
      await collection('mexerica_private_rooms').deleteMany({ ownerId: userId })
    },
  },
  {
    collection: 'mexerica_private_packets',
    holds:
      'Sealed private-room packets, opaque to the server; a packet names only its room and sender device',
    exported: false,
    why: 'A sealed packet belongs to the room that opened it, not the team ZIP',
    eraseTeam: async (teamId) => {
      const rooms = await collection('mexerica_private_rooms')
        .find({ teamId: sameTeam(teamId) }, { projection: { roomId: 1 } })
        .toArray()

      if (rooms.length)
        await collection('mexerica_private_packets').deleteMany({
          roomId: { $in: rooms.map((room) => room.roomId) },
        })
    },
    eraseAccount: async (userId) => {
      const rooms = await collection('mexerica_private_rooms')
        .find({ ownerId: userId }, { projection: { roomId: 1 } })
        .toArray()

      if (rooms.length)
        await collection('mexerica_private_packets').deleteMany({
          roomId: { $in: rooms.map((room) => room.roomId) },
        })
    },
  },
]
