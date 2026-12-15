import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { exclusive } from '@/lib/vault-lock'

import { approvalEnabled } from './vault-approval/approval'
import { dropEntryKeys } from './vault-entries/legacy-link'
import { markVaultUsed } from './vault-restart/generation'

import type { Computer } from '@/lib/vault'
import type { ClientSession } from 'mongodb'

type Reader = {
  _id: string
  userId: string
  computer?: Computer
  desktop?: true
  sessionId?: string
}
type Wrap = { deviceId: string }
const readers = () => db().collection<Reader & { state: string }>('vault_devices')
const retired = () =>
  db().collection<Computer & { vaultRetired?: boolean }>('agent_devices_forgotten')
const link = ({ userId, deviceId }: Computer) => ({
  'computer.userId': userId,
  'computer.deviceId': deviceId,
})
const computerId = (computer: Computer) => JSON.stringify([computer.userId, computer.deviceId])

async function boxLinks(linked: Computer[], session?: ClientSession) {
  const projection = { _id: 0, userId: 1, deviceId: 1 }
  const active = await db()
    .collection<Computer>('agent_devices')
    .find({ $or: linked, box: { $exists: true } }, { session, projection })
    .toArray()
  const gone = await retired()
    .find({ $or: linked, vaultRetired: true }, { session, projection })
    .toArray()

  return { active: new Set(active.map(computerId)), gone: new Set(gone.map(computerId)) }
}

async function personalReaders(devices: Reader[], session?: ClientSession) {
  const candidates = devices.filter((device) => !device.computer || device.desktop === true)
  const linked = candidates.flatMap((device) => (device.computer ? [device.computer] : []))

  if (!linked.length) return candidates
  const { active, gone } = await boxLinks(linked, session)

  return candidates.filter(
    ({ computer }) =>
      !computer || (!active.has(computerId(computer)) && !gone.has(computerId(computer))),
  )
}
const needsReader = () =>
  new AppError(
    409,
    'vault_personal_reader_required',
    'Keep a copy on an enrolled personal device. Open it there before trying again.',
  )
const blocked = () =>
  new AppError(
    409,
    'vault_box_in_use',
    'Nothing was deleted. A Vault owner must verify a copy on a personal device before you retry.',
  )

export async function requirePersonalReader(keys: Wrap[], enrolled: Reader[]) {
  const recipients = enrolled.filter((device) => keys.some((key) => key.deviceId === device._id))

  if (!(await personalReaders(recipients)).length) throw needsReader()
}

export async function requireRemainingReader(
  userId: string,
  leaving: string[],
  remaining: Reader[],
  session: ClientSession,
  box = false,
) {
  const keep = (await personalReaders(remaining, session)).map((device) => device._id)

  if (await dependsOn(userId, leaving, keep, session)) throw box ? blocked() : needsReader()
}

async function dependsOn(
  userId: string,
  leaving: string[],
  keep: string[],
  session?: ClientSession,
) {
  const query = { userId, 'keys.deviceId': { $in: leaving, $nin: keep } }

  for (const name of ['vault_items', 'mexerica_vault_entries']) {
    if (
      await db()
        .collection(name)
        .findOne(query, { session, projection: { _id: 1 } })
    )
      return true
  }

  return false
}

export async function checkRestartReaders(userId: string, session?: ClientSession) {
  const enrolled = await readers()
    .find(
      { userId, state: 'enrolled' },
      { session, projection: { _id: 1, computer: 1, desktop: 1 } },
    )
    .toArray()
  const links = enrolled.flatMap(({ computer }) => (computer ? [computer] : []))

  if (!links.length) return
  const { active, gone } = await boxLinks(links, session)
  const affected = enrolled
    .filter((d) => d.computer && active.has(computerId(d.computer)))
    .map((d) => d._id)

  if (!affected.length) return
  const keep = enrolled
    .filter((d) => !affected.includes(d._id) && !(d.computer && gone.has(computerId(d.computer))))
    .map((d) => d._id)

  if (await dependsOn(userId, affected, keep, session))
    throw new AppError(
      409,
      'vault_restart_box_reader',
      'Your Vault was not restarted. An item can only be opened on a Box. Save a copy on a personal device and verify that you can open it before trying again.',
    )
}

export async function checkComputerLink(computer: Computer) {
  if (await retired().findOne({ ...computer, vaultRetired: true }))
    throw new AppError(409, 'vault_devices_changed', 'This computer is no longer available.')
}

async function detachIsolated(userId: string, ids: string[], session: ClientSession) {
  for (const deviceId of ids) {
    await db()
      .collection<{ userId: string; keys: Wrap[] }>('vault_items')
      .updateMany(
        { userId, 'keys.deviceId': deviceId },
        { $pull: { keys: { deviceId } } },
        { session },
      )
    await dropEntryKeys(userId, deviceId, session)
    const removed = await readers().deleteOne(
      { userId, _id: deviceId, state: { $ne: 'retired' }, vaultOwner: { $exists: false } },
      { session },
    )

    if (!removed.deletedCount) throw blocked()
    await markVaultUsed(userId, session)
  }
}

async function protect(computer: Computer, session: ClientSession, isolated: boolean) {
  const { userId, deviceId } = computer

  await exclusive(
    userId,
    async () => {
      if (
        !isolated &&
        (await retired().findOne({ userId, deviceId, vaultRetired: true }, { session }))
      )
        return
      const linked = await readers()
        .find(link(computer), {
          session,
          projection: { _id: 1, userId: 1, sessionId: 1, state: 1, vaultOwner: 1 },
        })
        .toArray()

      for (const [owner, group] of Map.groupBy(linked, (d) => d.userId)) {
        const check = async () => {
          const ids = group.map((d) => d._id)
          const remaining = await readers()
            .find(
              { userId: owner, state: 'enrolled', _id: { $nin: ids } },
              { session, projection: { _id: 1, computer: 1, desktop: 1 } },
            )
            .toArray()

          await requireRemainingReader(owner, ids, remaining, session, true)
          if (
            isolated &&
            group.every((device) => device.state !== 'retired' && !('vaultOwner' in device))
          ) {
            if (
              approvalEnabled() &&
              (group.some((device) => device.sessionId) ||
                (!remaining.length && group.some((device) => device.state === 'enrolled')))
            )
              throw blocked()
            await detachIsolated(owner, ids, session)
          }
        }

        if (owner === userId) await check()
        else await exclusive(owner, check, session)
      }
      await retired().updateOne(
        { userId, deviceId },
        { $set: { vaultRetired: true } },
        { upsert: true, session },
      )
    },
    session,
  )
}

export function protectBox(
  userId: string,
  deviceId: string,
  session?: ClientSession,
  isolated = false,
) {
  const computer = { userId, deviceId }

  return session
    ? protect(computer, session, isolated)
    : withTransaction((tx) => protect(computer, tx, isolated))
}

export async function protectTeamBoxes(
  teamId: string,
  session: ClientSession,
  listed?: Computer[],
) {
  const boxes = await db()
    .collection<Computer & { box: { credentialScope?: string } }>('agent_devices')
    .find(
      { 'box.teamId': teamId, 'box.provider': { $ne: 'k8s' } },
      { projection: { userId: 1, deviceId: 1, 'box.credentialScope': 1 }, session },
    )
    .toArray()

  if (
    listed &&
    (listed.length !== boxes.length ||
      boxes.some(
        (box) => !listed.some((row) => row.userId === box.userId && row.deviceId === box.deviceId),
      ))
  )
    throw new AppError(409, 'box_busy', 'The computer list changed. Try again.')
  for (const box of boxes)
    await protectBox(
      box.userId,
      box.deviceId,
      session,
      box.box?.credentialScope === 'engine-restricted',
    )
}
