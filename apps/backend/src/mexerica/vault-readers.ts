import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { exclusive } from '@/lib/vault-lock'

import type { Computer } from '@/lib/vault'
import type { ClientSession } from 'mongodb'

type Reader = { _id: string; userId: string; computer?: Computer; desktop?: true }
type Wrap = { deviceId: string }
const readers = () => db().collection<Reader & { state: string }>('vault_devices')
const retired = () =>
  db().collection<Computer & { vaultRetired?: boolean }>('agent_devices_forgotten')
const link = ({ userId, deviceId }: Computer) => ({
  'computer.userId': userId,
  'computer.deviceId': deviceId,
})
const computerId = (computer: Computer) => JSON.stringify([computer.userId, computer.deviceId])

async function personalReaders(devices: Reader[], session?: ClientSession) {
  const candidates = devices.filter((device) => !device.computer || device.desktop === true)
  const linked = candidates.flatMap((device) => (device.computer ? [device.computer] : []))

  if (!linked.length) return candidates
  const projection = { _id: 0, userId: 1, deviceId: 1 }
  const active = await db()
    .collection<Computer>('agent_devices')
    .find({ $or: linked, box: { $exists: true } }, { session, projection })
    .toArray()
  const gone = await retired()
    .find({ $or: linked, vaultRetired: true }, { session, projection })
    .toArray()
  const excluded = new Set([...active, ...gone].map(computerId))

  return candidates.filter(
    (device) => !device.computer || !excluded.has(computerId(device.computer)),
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
  const query = { userId, 'keys.deviceId': { $in: leaving, $nin: keep } }

  for (const name of ['vault_items', 'mexerica_vault_entries']) {
    if (
      await db()
        .collection(name)
        .findOne(query, { session, projection: { _id: 1 } })
    )
      throw box ? blocked() : needsReader()
  }
}

export async function checkComputerLink(computer: Computer) {
  if (await retired().findOne({ ...computer, vaultRetired: true }))
    throw new AppError(409, 'vault_devices_changed', 'This computer is no longer available.')
}

async function protect(computer: Computer, session: ClientSession) {
  const { userId, deviceId } = computer

  await exclusive(
    userId,
    async () => {
      if (await retired().findOne({ userId, deviceId, vaultRetired: true }, { session })) return
      const linked = await readers()
        .find(link(computer), { session, projection: { _id: 1, userId: 1 } })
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

export function protectBox(userId: string, deviceId: string, session?: ClientSession) {
  const computer = { userId, deviceId }

  return session ? protect(computer, session) : withTransaction((tx) => protect(computer, tx))
}

export async function protectTeamBoxes(
  teamId: string,
  session: ClientSession,
  listed?: Computer[],
) {
  const boxes = await db()
    .collection<Computer>('agent_devices')
    .find(
      { 'box.teamId': teamId, 'box.provider': { $ne: 'k8s' } },
      { projection: { userId: 1, deviceId: 1 }, session },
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
  for (const box of boxes) await protectBox(box.userId, box.deviceId, session)
}
