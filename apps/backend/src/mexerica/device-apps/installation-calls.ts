// What the iPhone's routes for device apps (MEP-194) share: their dependencies, how an install is
// shown and removed, how its secret is renewed, and the checks run again before a call is handed
// out or its answer taken.
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { renewCredential, sameCredential } from './installations'
import { decideAccess, operationKind } from './policy'

import type { DeviceAppBodyRelay } from './bodies'
import type { DeviceAppGrantStore } from './grants'
import type {
  DeviceAppInstallation,
  DeviceAppInstallationStore,
  RegisteredInstallation,
} from './installations'
import type { LiveTurn } from './live-turn'
import type { PendingCallStore, PendingDeviceAppCall } from './pending'

export type InstallationRouteDeps = {
  installations: () => DeviceAppInstallationStore
  pending: () => PendingCallStore
  bodies: () => DeviceAppBodyRelay
  store: () => DeviceAppGrantStore
  /** Whether the person still belongs to this team. */
  member: (userId: string, teamId: string) => Promise<boolean>
  /** Whether the turn a call was sent from is still the conversation's active one, still tied. */
  turnLive: (turn: LiveTurn) => Promise<boolean>
  now: () => Date
  sleep: (ms: number) => Promise<void>
  pollMs: number
}

export const view = ({ _id, label, platform, operations, lastSeenAt }: DeviceAppInstallation) => ({
  installationId: _id,
  label,
  platform,
  operations,
  lastSeenAt: lastSeenAt.toISOString(),
})

/** The tool still waits, its turn still holds, the person is in the team and the grant allows it. */
export async function allowedNow(deps: InstallationRouteDeps, doc: PendingDeviceAppCall) {
  if (doc.aliveUntil <= deps.now()) return false
  const kind = operationKind(doc.app, doc.op)

  if (!kind || !(await deps.member(doc.userId, doc.teamId))) return false
  if (!(await deps.turnLive({ ...doc.turn, userId: doc.userId, teamId: doc.teamId }))) return false
  const access = await deps.store().access({
    userId: doc.userId,
    teamId: doc.teamId,
    botId: doc.botId,
    deviceId: doc.installationId,
    app: doc.app,
  })

  return decideAccess(kind, access).decision !== 'deny'
}

/**
 * The call, read again: still taken by this install, within its lease, still allowed, and the
 * secret that asked for it is still the install's and within its deadline.
 */
export async function stillTaken(
  deps: InstallationRouteDeps,
  {
    userId,
    id,
    callId,
    credentialHash,
  }: { userId: string; id: string; callId: string; credentialHash: string },
  allowed: (doc: PendingDeviceAppCall) => Promise<boolean>,
): Promise<PendingDeviceAppCall | null> {
  const doc = await deps.pending().get(callId)

  if (
    doc?.userId !== userId ||
    doc.installationId !== id ||
    doc.status !== 'claimed' ||
    !doc.leaseUntil ||
    doc.leaseUntil <= deps.now() ||
    !sameCredential(await deps.installations().get(userId, id), credentialHash, deps.now())
  )
    return null

  return (await allowed(doc)) ? doc : null
}

/** Removes an install with its grants and its waiting calls. */
export async function removeInstallation(deps: InstallationRouteDeps, userId: string, id: string) {
  await deps.installations().revoke(userId, id)
  await deps.pending().dropInstallation(userId, id)
  await deps.store().forgetDevice(userId, id)
}

/**
 * A kept install near its deadline comes back with a new secret; the old one stops. Past the
 * deadline the install and its grants are removed and the iPhone has to register anew.
 */
export async function renewedIfDue(deps: InstallationRouteDeps, found: RegisteredInstallation) {
  if (found.credential) return { registered: found, outcome: 'created' }
  const renewed = await renewCredential(deps.installations(), found.install, deps.now())

  if (renewed === 'expired') {
    await removeInstallation(deps, found.install.userId, found.install._id)
    logEvent('info', 'mexerica.device_app.installation', { outcome: 'expired' })
    throw new AppError(401, 'device_credential_expired', 'Register this iPhone again')
  }
  if (renewed === 'lost')
    throw new AppError(403, 'device_credential_invalid', 'Register this iPhone again')

  return renewed
    ? { registered: renewed, outcome: 'renewed' }
    : { registered: found, outcome: 'kept' }
}

export function parseFrame(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new AppError(400, 'invalid_request', 'Invalid request')
  }
}
