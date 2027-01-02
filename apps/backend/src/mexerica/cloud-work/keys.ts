// A project's Vault keys on a cloud computer. The computer makes its own key pair, and a device of the
// person's wraps the items for it: the server holds copies it cannot open. The work waits for that,
// with the computer free to sleep, or goes on without them if the person says so.
import { randomUUID } from 'node:crypto'

import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'
import { MAX_DEVICES, devices, exclusive, items as vaultItems } from '@/lib/vault'

import { cloudMachines } from '../box-drivers/machines'
import { assertVaultHolder } from '../vault-approval/approval'

import { closeKeysCards, showKeysCard } from './keys-card'
import { offeredKeys } from './keys-offer'

import type { CloudMachine } from '../box-drivers/machines'
import type { CloudWorkOwner } from './computer'
import type { CloudWorkDeps } from './deps'
import type { KeysOffer } from './keys-offer'

/** A question older than this is asked again. */
const ASK_LASTS_MS = 24 * 60 * 60_000

const ownerOf = ({ workId, teamId, userId }: CloudMachine): CloudWorkOwner | null =>
  workId ? { workId, teamId, userId } : null

const changed = () =>
  new AppError(409, 'cloud_keys_changed', 'This request changed. Look at it again.')

async function goWithout(row: CloudMachine, deps: CloudWorkDeps) {
  const { modifiedCount } = await cloudMachines().updateOne(
    { _id: row._id, 'keys.state': 'asked', 'keys.at': row.keys?.at },
    { $set: { 'keys.state': 'none', 'keys.items': [] } },
  )
  const owner = ownerOf(row)

  if (!owner) return false
  await closeKeysCards(owner.workId)
  if (modifiedCount) deps.arrived(owner)

  return modifiedCount > 0
}

/** Null when it can make none: the work goes on, and its Agent finds no key there. */
async function keyOf(row: CloudMachine, deviceId: string, deps: CloudWorkDeps) {
  try {
    return await deps.makeKey(row.userId, row.teamId, deviceId)
  } catch (error) {
    logError('mexerica.cloud_work.key_not_made', error, {
      team_id: row.teamId,
      cloud_machine_id: row._id,
    })

    return null
  }
}

/** A key saved again, turned on or off, or another project, makes the card one nobody can say yes to. */
const asksFor = (keys: NonNullable<CloudMachine['keys']>, { project, items }: KeysOffer) =>
  keys.projectId === project._id &&
  keys.items.length === items.length &&
  items.every(({ id, updatedAt }) =>
    keys.items.some((one) => one.id === id && one.updatedAt.getTime() === updatedAt.getTime()),
  )

/**
 * Whether what waits for this computer has to wait for its keys too. Asked once per computer, only
 * for what its own person wrote, and only when the project has keys of theirs turned on.
 */
export async function awaitKeys(row: CloudMachine, deps: CloudWorkDeps): Promise<boolean> {
  const owner = ownerOf(row)
  const { keys } = row

  if (!owner || !row.deviceId || (keys && keys.state !== 'asked')) return false
  const offer = await offeredKeys(owner)

  if (!offer?.items.length) {
    if (keys) await goWithout(row, deps)

    return false
  }
  const now = deps.now()

  if (keys && now.getTime() - keys.at.getTime() < ASK_LASTS_MS && asksFor(keys, offer)) {
    await showKeysCard(row, offer.project.name)

    return true
  }
  if (!keys && !(await deps.askedByItsPerson(owner))) return false
  // Its first key stands for as long as it exists: another one is never asked for.
  const publicKey = keys?.publicKey ?? (await keyOf(row, row.deviceId, deps))

  if (!publicKey) return false
  const asked = {
    state: 'asked' as const,
    // Of its own, so a yes to the card this replaces is refused.
    at: new Date(Math.max(now.getTime(), (keys?.at.getTime() ?? 0) + 1)),
    publicKey,
    projectId: offer.project._id,
    items: offer.items,
  }
  const { modifiedCount } = await cloudMachines().updateOne(
    {
      _id: row._id,
      endingAt: { $exists: false },
      ...(keys ? { 'keys.state': 'asked', 'keys.at': keys.at } : { keys: { $exists: false } }),
    },
    { $set: { keys: asked } },
  )

  // Another server asked, or the computer goes: looked at again shortly.
  if (modifiedCount) await showKeysCard({ ...row, keys: asked }, offer.project.name)

  return true
}

export type KeysGiven = {
  cloudMachineId: string
  askedAt: string
  publicKey: string
  items: { id: string; updatedAt: string; wrapped: string }[]
}

/** Writes the copies a device of the person's made: all of those asked for, or nothing. */
export async function giveKeys(
  who: { userId: string; teamId: string; sessionId: string | undefined },
  given: KeysGiven,
  deps: CloudWorkDeps,
): Promise<void> {
  const { userId, teamId } = who

  const [by] = await assertVaultHolder(userId, who.sessionId)
  const row = await cloudMachines().findOne({ _id: given.cloudMachineId, userId, teamId })
  const owner = row && ownerOf(row)
  const { keys, deviceId } = row ?? {}

  if (!row || !owner || !deviceId || row.endingAt || keys?.state !== 'asked') throw changed()
  const offer = (await deps.isMember(userId, teamId)) ? await offeredKeys(owner) : null
  const asked = new Map(keys.items.map((item) => [item.id, item]))
  const sent = new Set(given.items.map(({ id }) => id))

  if (
    keys.at.toISOString() !== given.askedAt ||
    deps.now().getTime() - keys.at.getTime() >= ASK_LASTS_MS ||
    keys.publicKey !== given.publicKey ||
    sent.size !== given.items.length ||
    sent.size !== asked.size ||
    given.items.some(({ id, updatedAt }) => asked.get(id)?.updatedAt.toISOString() !== updatedAt) ||
    keys.items.some(({ id }) => !offer?.items.some((item) => item.id === id))
  )
    throw changed()
  const computer = { userId, deviceId }

  await exclusive(userId, () =>
    withTransaction(async (session) => {
      const now = new Date()
      const claimed = await cloudMachines().updateOne(
        {
          _id: row._id,
          endingAt: { $exists: false },
          'keys.state': 'asked',
          'keys.at': keys.at,
        },
        { $set: { 'keys.state': 'given', 'keys.by': by } },
        { session },
      )

      if (!claimed.modifiedCount) throw changed()
      if ((await devices().countDocuments({ userId }, { session })) >= MAX_DEVICES)
        throw new AppError(409, 'vault_device_limit', 'Your Vault has too many devices')
      const reader = randomUUID()

      await devices().insertOne(
        {
          _id: reader,
          userId,
          name: 'Mexerica Cloud',
          publicKey: given.publicKey,
          state: 'enrolled',
          createdAt: now,
          enrolledAt: now,
          computer,
          cloud: true,
        },
        { session },
      )
      for (const { id, updatedAt, wrapped } of given.items) {
        // An item saved again since the card was shown has another key: this copy would not open it.
        const { modifiedCount } = await vaultItems().updateOne(
          { _id: id, userId, updatedAt: new Date(updatedAt) },
          {
            $push: { keys: { deviceId: reader, wrapped } },
            $set: { updatedAt: new Date(Math.max(now.getTime(), Date.parse(updatedAt) + 1)) },
          },
          { session },
        )

        if (!modifiedCount) throw changed()
      }
    }),
  )
  await closeKeysCards(owner.workId)
  deps.arrived(owner)
  logEvent('info', 'mexerica.cloud_work.keys_given', {
    team_id: teamId,
    user_id: userId,
    cloud_machine_id: row._id,
    keys: given.items.length,
  })
}

/** The person goes on without them: nothing is written in their Vault. */
export async function goWithoutKeys(
  sessionId: string,
  userId: string,
  requestId: string,
  deps: CloudWorkDeps,
): Promise<boolean> {
  const row = await cloudMachines().findOne({
    workId: sessionId,
    userId,
    'keys.state': 'asked',
  })

  if (!row?.keys || !requestId.endsWith(`${row._id}-${String(row.keys.at.getTime())}`)) return false

  return goWithout(row, deps)
}

/** Takes back the copies of items the project or its person no longer lets this computer have. */
async function takeBack(row: CloudMachine, deps: Pick<CloudWorkDeps, 'isMember'>): Promise<void> {
  const owner = ownerOf(row)
  const { userId, teamId, deviceId } = row

  if (!owner || !deviceId) return
  const offer = (await deps.isMember(userId, teamId)) ? await offeredKeys(owner) : null
  const keep = (row.keys?.items ?? [])
    .filter(({ id }) => offer?.items.some((item) => item.id === id))
    .map(({ id }) => id)

  await exclusive(userId, async () => {
    const [reader, giver] = await Promise.all([
      devices().findOne({ userId, cloud: true, 'computer.deviceId': deviceId }),
      devices().findOne({ _id: row.keys?.by, userId, state: 'enrolled' }),
    ])

    // What a device no longer in the Vault gave goes with it.
    if (reader)
      await vaultItems().updateMany(
        { userId, _id: { $nin: giver ? keep : [] }, 'keys.deviceId': reader._id },
        { $pull: { keys: { deviceId: reader._id } } },
      )
  })
}

/** After a change to who may use what; the sweep runs it for everyone, for what changed elsewhere. */
export async function takeBackKeys(
  filter: { userId?: string },
  deps: Pick<CloudWorkDeps, 'isMember'>,
): Promise<void> {
  const rows = await cloudMachines()
    .find({ ...filter, 'keys.state': 'given', endingAt: { $exists: false } })
    .toArray()

  for (const row of rows)
    await takeBack(row, deps).catch((error: unknown) => {
      logError('mexerica.cloud_work.keys_take_back_failed', error, {
        team_id: row.teamId,
        cloud_machine_id: row._id,
      })
    })
}
