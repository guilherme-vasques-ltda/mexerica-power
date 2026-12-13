import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

import { boxConnection } from '@/lib/agent/devices/box-instabox-account'
import { confirmEngineIsolation } from '@/lib/agent/devices/instabox-machines'
import { hashDeviceSecret } from '@/lib/agent/devices/join-tokens'
import { agentDevices } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { getNuphosUserById, getTeamMembership } from '@/lib/identity'

import type { AgentDevice, AgentDeviceBox } from '@/lib/agent/devices/store'

const PREFIX = 'mxe_'
const STATE_TIMEOUT_MS = 5_000
const invalid = () => new AppError(401, 'unauthorized', 'Invalid engine host credential')

function tokenOf(header: string | undefined) {
  if (!header || !/^Bearer[ \t]/i.test(header)) return

  return header.slice(7).trimStart()
}

export function isEngineHostBearer(header: string | undefined): boolean {
  return tokenOf(header)?.startsWith(PREFIX) ?? false
}

export function engineHostBearerHash(header: string | undefined): string | undefined {
  const token = tokenOf(header)

  return token && /^mxe_[A-Za-z0-9_-]{43}$/.test(token) ? hashDeviceSecret(token) : undefined
}

export function createEngineHostCredential() {
  const credential = `${PREFIX}${randomBytes(32).toString('base64url')}`

  return { credential, credentialHash: hashDeviceSecret(credential) }
}

export type EngineHostIdentity = {
  computer: { userId: string; deviceId: string }
  ownerId: string
  teamId: string
  installationId: string
}

type EngineHostBinding = Partial<
  Pick<EngineHostIdentity, 'teamId' | 'ownerId' | 'installationId'> & { deviceId: string }
>

function sameBinding(
  { computer: { deviceId }, teamId, ownerId, installationId }: EngineHostIdentity,
  expected: EngineHostBinding,
): boolean {
  return (
    deviceId === (expected.deviceId ?? deviceId) &&
    teamId === (expected.teamId ?? teamId) &&
    ownerId === (expected.ownerId ?? ownerId) &&
    installationId === (expected.installationId ?? installationId)
  )
}

function activeEngineHost(box: AgentDeviceBox, credentialHash: string) {
  const host = box.engineHost
  const installationId: unknown = host?.installationId

  if (
    host?.active !== true ||
    host.credentialHash !== credentialHash ||
    typeof installationId !== 'string' ||
    !installationId.trim() ||
    !host.ownerId ||
    box.createdBy !== host.ownerId
  )
    throw invalid()

  return host
}

function bindingOf(device: AgentDevice | null, credentialHash: string) {
  if (!device?.credentialHash || !device.credentialIssuedAt) throw invalid()
  const box = device.box

  if (
    box?.credentialScope !== 'engine-restricted' ||
    box.provider !== 'instabox' ||
    !box.sandboxId ||
    !box.teamId
  )
    throw invalid()
  const host = activeEngineHost(box, credentialHash)
  const identity: EngineHostIdentity = {
    computer: { userId: device.userId, deviceId: device.deviceId },
    ownerId: host.ownerId,
    teamId: box.teamId,
    installationId: host.installationId,
  }

  return { identity, box, sandboxId: box.sandboxId }
}

async function runningNow(box: AgentDeviceBox, sandboxId: string): Promise<boolean> {
  return Promise.race([
    boxConnection(box, STATE_TIMEOUT_MS)
      .then((conn) => confirmEngineIsolation(conn, sandboxId, box.engineHost!.installationId))
      .catch(() => false),
    sleep(STATE_TIMEOUT_MS, false, { ref: false }),
  ])
}

export async function authenticateEngineHost(
  header: string | undefined,
  expected: EngineHostBinding = {},
): Promise<EngineHostIdentity> {
  const credentialHash = engineHostBearerHash(header)

  if (!credentialHash) throw invalid()
  const lookup = () => agentDevices().findOne({ 'box.engineHost.credentialHash': credentialHash })
  const { identity, box, sandboxId } = bindingOf(await lookup(), credentialHash)
  const { ownerId, teamId, computer } = identity

  if (!sameBinding(identity, expected) || !(await runningNow(box, sandboxId))) throw invalid()
  const [current, owner, membership] = await Promise.all([
    lookup(),
    getNuphosUserById(ownerId),
    getTeamMembership(ownerId, teamId),
  ])
  const live = bindingOf(current, credentialHash)

  if (
    !owner ||
    !membership ||
    !sameBinding(live.identity, { ...identity, deviceId: computer.deviceId }) ||
    live.identity.computer.userId !== computer.userId ||
    live.sandboxId !== sandboxId
  )
    throw invalid()

  return identity
}
