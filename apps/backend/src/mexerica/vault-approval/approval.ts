// Approving or removing a Vault device takes another enrolled device of the person, and removing
// one ends only its own sign-in session (MEP-539). Off unless MEXERICA_VAULT_APPROVAL_V2: with it
// off the server keeps its earlier behavior. A device is tied to a session in two ways only: the
// session that added it, or one that proves it holds the device's key (`proveDevice`).
import { ObjectId } from 'mongodb'

import { bool } from '@/config/env'
import { recheckTunnels } from '@/lib/agent/devices/local-runtime/recheck'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { userSessions } from '@/lib/identity/sessions'
import { closeSessionTunnels } from '@/mexerica/session-tunnels'
import {
  beforeHistory,
  everRestarted,
  markVaultUsed,
  restartEnabled,
  vaultEverUsed,
} from '@/mexerica/vault-restart/generation'

import type { ClientSession, Collection } from 'mongodb'

/**
 * On only with the restart on too: approval asks for an enrolled device, and someone who lost
 * every device, or whose account predates the marks, has no other way back into their Vault.
 */
export const approvalEnabled = () => bool('MEXERICA_VAULT_APPROVAL_V2', false) && restartEnabled()

/** The device as these checks need it: its id, state, key and the session tied to it. */
export type DeviceTie = { _id: string; state: string; publicKey: string; sessionId?: string }

type DeviceDoc = DeviceTie & {
  userId: string
  name: string
  createdAt: Date
  enrolledAt?: Date
  computer?: { userId: string; deviceId: string }
  desktop?: true
}

/** Who asks, as the routes pass it: their session, and the device a removal took out. */
export type Caller = {
  sessionId?: string
  removed?: DeviceTie
  /** The removed device's session, deleted in the removal's own transaction. */
  sessionEnded?: boolean
}

export const devices = (): Collection<DeviceDoc> => db().collection('vault_devices')

/**
 * A device that may approve and remove others: one of the person's own. A computer that reads on
 * their behalf (a Box) never does; Desktop's link on the person's own device still does.
 */
const APPROVER = { $or: [{ computer: { $exists: false } }, { desktop: true as const }] }

const approves = (device: Partial<DeviceDoc>) => !device.computer || device.desktop === true

/** An enrolled device of this person, other than `target`, tied to the calling session. */
async function enrolledHere(userId: string, sessionId: string | undefined, target: DeviceTie) {
  if (!sessionId || target.sessionId === sessionId) return false

  return !!(await devices().findOne({
    userId,
    state: 'enrolled',
    sessionId,
    _id: { $ne: target._id },
    ...APPROVER,
  }))
}

const notAllowed = () =>
  new AppError(403, 'vault_approver_required', 'Do this from another device already in your Vault')

/**
 * Acting for the person's Vault as a device in it does (its password, MEP-1017): the calling
 * session must be tied to an enrolled device of the person's own, whatever the approval switch
 * says. A session ties to one by adding it or by proving it holds the device's key. Answers the
 * ids of the devices the session is tied to, one as a rule.
 */
export async function assertVaultHolder(userId: string, sessionId: string | undefined) {
  const holders = sessionId
    ? await devices()
        .find({ userId, state: 'enrolled', sessionId, ...APPROVER }, { projection: { _id: 1 } })
        .toArray()
    : []

  if (!holders.length)
    throw new AppError(
      403,
      'vault_password_holder_required',
      'Confirm this device in your Vault first',
    )

  return holders.map((one) => one._id)
}

/** An enrolled device of the person's own, by id: one a computer link alone holds never is. */
export function ownEnrolledDevice(userId: string, deviceId: string) {
  return devices().findOne({ _id: deviceId, userId, state: 'enrolled', ...APPROVER })
}

/** Approving takes another enrolled device; the pending device's own session never approves it. */
export async function assertApprover(
  userId: string,
  sessionId: string | undefined,
  target: DeviceTie,
) {
  if (approvalEnabled() && !(await enrolledHere(userId, sessionId, target))) throw notAllowed()
}

/**
 * Removing takes another enrolled device of the person's own, or the device itself (its own
 * session). The last enrolled device, and the last one that can approve, are never removed: a vault
 * with none would take anyone's next device as its first, and one of computers alone is stuck.
 */
export async function assertRemover(
  userId: string,
  sessionId: string | undefined,
  target: DeviceTie,
  enrolled: { all: number; approvers: number },
) {
  if (!approvalEnabled()) return
  const itself = !!target.sessionId && target.sessionId === sessionId
  // The last device that can approve stays, even with a computer still enrolled: a Vault of
  // computers alone could never let a new device in.
  const lastApprover = approves(target) && enrolled.approvers <= 1

  if (!itself && !(await enrolledHere(userId, sessionId, target))) throw notAllowed()
  if (target.state === 'enrolled' && (enrolled.all <= 1 || lastApprover))
    throw new AppError(
      409,
      'vault_last_enrolled',
      'This is the last device in your Vault; it stays',
    )
}

/**
 * Inside the removal's transaction: deletes the one session tied to the removed device, never the
 * caller's and never any other, so the device and its session go together or not at all.
 */
async function endTiedSession(
  userId: string,
  removed: DeviceTie,
  callerSession: string | undefined,
  session: ClientSession,
) {
  if (
    !removed.sessionId ||
    removed.sessionId === callerSession ||
    !ObjectId.isValid(removed.sessionId)
  )
    return false
  const ended = await userSessions().deleteOne(
    { _id: new ObjectId(removed.sessionId), userId },
    { session },
  )

  return ended.deletedCount === 1
}

/** The session that added a device is tied to it; another session adding the same key never moves it. */
export async function tieAddedDevice(
  userId: string,
  deviceId: string,
  sessionId: string | undefined,
) {
  if (sessionId)
    await devices().updateOne(
      { _id: deviceId, userId, sessionId: { $exists: false } },
      { $set: { sessionId } },
    )
}

/** The device to approve, checked first (`assertApprover`); null when it is not there. */
export async function approvable(userId: string, deviceId: string, caller: Caller | undefined) {
  const device = await devices().findOne({ _id: deviceId, userId })

  if (device) await assertApprover(userId, caller?.sessionId, device)

  return device
}

/**
 * Deletes the device inside the removal's transaction, once the removal checks pass
 * (`assertRemover`), and keeps it on `caller` for `afterRemoval`. Nothing deleted when absent.
 */
export async function removeChecked(
  userId: string,
  deviceId: string,
  caller: Caller | undefined,
  session: ClientSession,
) {
  const target = await devices().findOne({ _id: deviceId, userId }, { session })

  if (!target) return { deletedCount: 0 }
  const enrolled = {
    all: await devices().countDocuments({ userId, state: 'enrolled' }, { session }),
    approvers: await devices().countDocuments(
      { userId, state: 'enrolled', ...APPROVER },
      { session },
    ),
  }

  await assertRemover(userId, caller?.sessionId, target, enrolled)
  const removed = await devices().deleteOne({ _id: deviceId, userId }, { session })

  if (removed.deletedCount === 1) await markVaultUsed(userId, session)

  if (caller && removed.deletedCount === 1) {
    caller.removed = target
    if (approvalEnabled())
      caller.sessionEnded = await endTiedSession(userId, target, caller.sessionId, session)
  }

  return removed
}

/**
 * What the removal answers, after its commit: nothing with the switch off, else whether the
 * device's session was ended with it. Its tunnels close here; failing that, the session is
 * already gone, and they close at the next recheck.
 */
export async function afterRemoval(userId: string, caller: Caller) {
  if (!approvalEnabled() || !caller.removed) return {}
  const id = caller.removed.sessionId

  if (caller.sessionEnded && id)
    await Promise.all([closeSessionTunnels(userId, [id]), recheckTunnels(userId)]).catch(() => null)

  return { sessionEnded: caller.sessionEnded === true }
}

/**
 * Whether a device added now may be the vault's first, enrolled on its own: only an account that
 * never had a vault: no device ever, no item, no entry, never started again. Another starts over
 * only by the restart (RC4); a Vault started again, whichever switch is on.
 */
export async function firstAllowed(userId: string) {
  if (await everRestarted(userId)) return false
  if (!approvalEnabled()) return true
  if ((await vaultEverUsed(userId)) || (await beforeHistory(userId))) return false
  const [item, entry] = await Promise.all([
    db()
      .collection('vault_items')
      .findOne({ userId }, { projection: { _id: 1 } }),
    db()
      .collection('mexerica_vault_entries')
      .findOne({ userId }, { projection: { _id: 1 } }),
  ])

  return !item && !entry
}
