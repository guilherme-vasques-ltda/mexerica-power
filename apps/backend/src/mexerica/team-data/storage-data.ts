// What bot storage keeps, for the registry: its rows go only once their bytes are gone (MEP-180).
import { config } from '@/config'
import { db } from '@/lib/db'

import { forgetConnection } from '../bot-storage/connections'
import { dropDeviceFiles } from '../bot-storage/device'
import { HOLDS_BYTES, bytesIn } from '../bot-storage/move-items'

import { eraseAccountDrive, eraseTeamDrive } from './drive-erasure'
import { noteDeviceFiles, noteOwnBuckets } from './receipt-note'
import { sameTeam } from './sign-in-erasure'

const collection = (name: string) =>
  db().collection<{ _id: string } & Record<string, unknown>>(name)

const storage = (
  name:
    'files' | 'spaces' | 'connections' | 'connection_heads' | 'deletions' | 'moves' | 'move_items',
) => collection(`mexerica_storage_${name}`)
const STORAGE_FIRST = 'Bot storage removes these bytes, or hands them over, first'

/**
 * Files on a person's computer are deleted there if it is on; it being off never holds this up.
 * The receipt says some may stay there before any batch of their records goes, so an erasure cut
 * half way and taken up again, or one that met a file written meanwhile, never ends without it.
 */
const dropOffDevices = (key: string, filter: Record<string, unknown>) =>
  dropDeviceFiles(filter, config.mexericaBotStorage.maxFileBytes, {}, (batch) =>
    noteDeviceFiles(key, batch.length),
  )

/**
 * A move's rows go once none names bytes: a copy on its way, an old copy kept for the person's yes
 * or a leftover. Rows that hold nothing go first, each in one write, so a copy that starts at the
 * same time either finds its row gone or keeps it, and the erasure waits for it.
 */
async function eraseMoves(filter: Record<string, unknown>) {
  await storage('move_items').deleteMany({ ...filter, $nor: [HOLDS_BYTES as never] })
  if (await storage('move_items').findOne(filter, { projection: { _id: 1 } }))
    throw new Error(`A move still holds copies of files. ${STORAGE_FIRST}`)
  await storage('moves').deleteMany(filter)
}

/**
 * A stored file goes with its bytes, which only bot storage can remove from where they are; until
 * it does, the team's erasure stays pending and nothing of its storage goes, not even the bucket
 * secret the bytes need. The spaces and the team's buckets go once no file is left.
 */
export async function eraseTeamStorage(teamId: string) {
  const buckets = (
    await storage('connections')
      .find({ teamId: sameTeam(teamId) }, { projection: { _id: 1 } })
      .toArray()
  ).map((row) => row._id)
  const inBuckets = await storage('files').distinct('location.connectionId', {
    teamId: sameTeam(teamId),
  })

  // Noted as soon as a bucket is seen, before anything that defers the erasure.
  await noteOwnBuckets(`team:${teamId}`, [...buckets, ...inBuckets])
  await dropOffDevices(`team:${teamId}`, { teamId: sameTeam(teamId) })
  await eraseTeamDrive(teamId)
  if (await storage('files').findOne({ teamId: sameTeam(teamId) }, { projection: { _id: 1 } })) {
    throw new Error(`A team's stored files are left. ${STORAGE_FIRST}`)
  }
  if (
    await storage('connection_heads').findOne(
      { connectionId: { $in: buckets }, teamId: { $not: sameTeam(teamId) } },
      { projection: { _id: 1 } },
    )
  )
    throw new Error(`Another team still points at this team's bucket. ${STORAGE_FIRST}`)
  await eraseMoves({ teamId: sameTeam(teamId) })
  // A bot's open requests to delete files name the team's spaces, so they go first.
  const spaces = await storage('spaces')
    .find({ teamId: sameTeam(teamId) }, { projection: { _id: 1 } })
    .toArray()

  await storage('deletions').deleteMany({ spaceId: { $in: spaces.map((space) => space._id) } })
  await dropEmptySpaces({ teamId: sameTeam(teamId) })
  if (await storage('spaces').findOne({ teamId: sameTeam(teamId) }, { projection: { _id: 1 } }))
    throw new Error(`A team's storage changed during erasure. ${STORAGE_FIRST}`)
  await storage('connection_heads').deleteMany({ teamId: sameTeam(teamId) })
  await storage('connections').deleteMany({ teamId: sameTeam(teamId) })
  for (const id of buckets) forgetConnection(id)
}

/**
 * A person's buckets go once nothing of theirs is left in a team's storage: no space they pay for,
 * no file that names them as its author, and no space or file that needs one of their buckets.
 */
export async function eraseAccountStorage(userId: string) {
  const buckets = (
    await storage('connections')
      .find({ userId }, { projection: { _id: 1 } })
      .toArray()
  ).map((row) => row._id)

  await noteOwnBuckets(`account:${userId}`, buckets)
  await dropOffDevices(`account:${userId}`, { 'location.userId': userId })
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
  await eraseAccountDrive(userId)
  await dropEmptySpaces({ ...theirs, kind: 'document' })
  const left =
    (await storage('spaces').findOne(theirs, { projection: { _id: 1 } })) ??
    (await storage('files').findOne(
      { $or: [{ 'createdBy.userId': userId }, { 'location.connectionId': { $in: buckets } }] },
      { projection: { _id: 1 } },
    )) ??
    (await storage('connection_heads').findOne(
      { connectionId: { $in: buckets }, userId: { $ne: userId } },
      { projection: { _id: 1 } },
    )) ??
    // Another payer's move may still keep old copies in, or write to, one of these buckets.
    (await storage('move_items').findOne(bytesIn(buckets) as never, { projection: { _id: 1 } }))

  if (left) throw new Error(`A team's storage still holds this person's data. ${STORAGE_FIRST}`)
  await eraseMoves({ payerUserId: userId })
  await storage('connection_heads').deleteMany({ userId })
  await storage('connections').deleteMany({ userId })
  for (const id of buckets) forgetConnection(id)
}

/** A space nothing is kept in goes; one that changed since it was read stays for the next pass. */
export async function dropEmptySpaces(filter: Record<string, unknown>) {
  const spaces = await storage('spaces')
    .find(filter, { projection: { _id: 1, revision: 1 } })
    .toArray()

  for (const space of spaces) {
    if (await storage('files').findOne({ spaceId: space._id }, { projection: { _id: 1 } })) continue
    await storage('spaces').deleteOne({
      ...filter,
      _id: space._id,
      revision: space.revision ?? null,
    })
  }
}

/**
 * Takes up what a storage write already running when a receipt was given left behind: a bucket
 * test that ended late, a first use that made a space, an upload that counted its bytes. Rows
 * that bytes still need stay, and the pass reports them.
 */
export async function sweepErasedStorage() {
  const [authors, payers, asked, owners, counted, spaceTeams, bucketTeams, movers, moveTeams] =
    await Promise.all([
      storage('files').distinct('createdBy.userId'),
      storage('spaces').distinct('payerUserId'),
      // A bot's request read before its space changed hands may be all that still names a payer.
      storage('deletions').distinct('payerUserId'),
      storage('connections').distinct('userId'),
      storage('connection_heads').distinct('userId'),
      storage('spaces').distinct('teamId'),
      storage('connections').distinct('teamId'),
      storage('moves').distinct('payerUserId'),
      storage('moves').distinct('teamId'),
    ])
  const users = [
    ...new Set([
      ...authors,
      ...payers,
      ...asked,
      ...owners,
      ...counted,
      ...movers,
      ...(await usageIds()),
    ]),
  ]
  // Receipts name a team by its lowercase id; rows may keep the case a route was given.
  const teamIds = [
    ...new Set([...spaceTeams, ...bucketTeams, ...moveTeams].map((id) => String(id).toLowerCase())),
  ]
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
        // Its own erasure takes the bots' requests before the spaces that find them.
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
