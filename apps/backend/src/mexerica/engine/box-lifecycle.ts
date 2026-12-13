import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { revokeComputerAccessGrants } from '@/lib/agent/devices/computer-access-grants'
import { issueDeviceJoinToken } from '@/lib/agent/devices/join-tokens'
import { waitForPresence } from '@/lib/agent/devices/presence'
import { agentDevices } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { enrollIsolatedBox, resumeIsolatedBox, stopIsolatedBox } from './box-provision'

import type { AgentDeviceBox } from '@/lib/agent/devices/store'
import type { Sandbox } from '@insforge/instabox-sdk'

type Device = { userId: string; deviceId: string; label: string; box: AgentDeviceBox }
const failed = () => new AppError(503, 'box_unavailable', 'Isolated computer unavailable')

function hostFilter({ userId, deviceId, box }: Device) {
  if (
    box.credentialScope !== 'engine-restricted' ||
    !box.engineHost ||
    !box.sandboxId ||
    box.createdBy !== userId ||
    box.engineHost.ownerId !== userId ||
    box.accountId
  )
    throw failed()

  return {
    userId,
    deviceId,
    'box.sandboxId': box.sandboxId,
    'box.teamId': box.teamId,
    'box.createdBy': userId,
    'box.credentialScope': 'engine-restricted' as const,
    'box.engineHost.ownerId': userId,
    'box.engineHost.installationId': box.engineHost.installationId,
  }
}

const transition = 'box.engineHost.transition'
const transitionToken = `${transition}.token` as const
const transitionUntil = `${transition}.until` as const
const transitionMs = 5 * 60_000

export type BoxTransition = { token: string; check: () => Promise<void> }

export async function withIsolatedBoxTransition<T>(
  device: Device,
  kind: 'pause' | 'resume',
  run: (lease: BoxTransition) => Promise<T>,
): Promise<T> {
  const host = hostFilter(device)
  const token = randomUUID()
  const now = new Date()
  const ownership = { ...host, [transitionToken]: token }
  const locked = () => new AppError(409, 'box_busy', 'The computer is already pausing or resuming.')
  const result = await agentDevices().updateOne(
    { ...host, $nor: [{ [transitionUntil]: { $gt: now } }] },
    {
      $set: {
        [transition]: { token, until: new Date(now.getTime() + transitionMs) },
        'box.engineHost.active': false,
      },
    },
  )

  if (!result.matchedCount) throw locked()

  const check = async () => {
    if (!(await agentDevices().findOne({ ...ownership, [transitionUntil]: { $gt: new Date() } })))
      throw locked()
  }

  try {
    if (kind === 'pause') await revokeComputerAccessGrants(device.deviceId)

    return await run({ token, check })
  } finally {
    await agentDevices()
      .updateOne(ownership, { $unset: { [transition]: '' } })
      .catch((error: unknown) => {
        logError('agent.box.transition_release_failed', error)
      })
  }
}

async function executeOnBox(
  machine: Sandbox,
  command: string,
  stdin?: string,
): Promise<{ exitCode: number; stdout: string }> {
  const result = await machine.commands
    .run(command, { stdin, timeoutMs: 30_000, cwd: '/' })
    .catch(() => {
      throw failed()
    })

  if (result.timedOut || result.truncated) throw failed()

  return { exitCode: result.exitCode, stdout: result.stdout }
}

export async function quiesceIsolatedBox(device: Device, machine: Sandbox) {
  if (machine.sandboxId !== device.box.sandboxId) throw failed()
  await stopIsolatedBox((command) => executeOnBox(machine, command))
}

export async function startIsolatedBox(
  device: Device,
  machine: Sandbox,
  apiUrl: string,
  stage: 'create' | 'resume',
  lease?: BoxTransition,
) {
  const { userId, deviceId, label, box } = device
  const image = config.box.isolatedImage

  if (
    !image ||
    box.credentialScope !== 'engine-restricted' ||
    !box.sandboxId ||
    machine.sandboxId !== box.sandboxId ||
    box.createdBy !== userId ||
    box.accountId ||
    !apiUrl.startsWith('https://')
  )
    throw failed()
  const filter = {
    userId,
    deviceId,
    'box.sandboxId': box.sandboxId,
    'box.teamId': box.teamId,
    'box.createdBy': userId,
    'box.credentialScope': 'engine-restricted' as const,
  }
  const execute = (command: string, stdin?: string) => executeOnBox(machine, command, stdin)
  const leaseFilter = () =>
    lease ? { [transitionToken]: lease.token, [transitionUntil]: { $gt: new Date() } } : {}
  const activate = async (id: string, publicKey?: string) => {
    const result = await agentDevices().updateOne(
      {
        ...filter,
        ...leaseFilter(),
        'box.engineHost.installationId': id,
        credentialHash: { $exists: true },
      },
      {
        $set: {
          'box.engineHost.active': true,
          ...(publicKey ? { 'box.engineHost.publicKey': publicKey } : {}),
        },
      },
    )

    if (!result.matchedCount) throw failed()
  }
  const deactivate = async (id: string) => {
    await agentDevices().updateOne(
      {
        ...filter,
        ...(lease ? { [transitionToken]: lease.token } : {}),
        'box.engineHost.installationId': id,
      },
      { $set: { 'box.engineHost.active': false } },
    )
  }

  if (stage === 'resume') {
    if (!box.engineHost?.publicKey || !lease) throw failed()
    await resumeIsolatedBox(image, box.engineHost.installationId, { execute, activate, deactivate })

    return
  }
  await enrollIsolatedBox(
    image,
    { userId, deviceId, apiUrl, teamId: box.teamId },
    {
      execute,
      activate,
      deactivate,
      issue: async () =>
        (await issueDeviceJoinToken(userId, { deviceId, label, expiresInSec: 180 })).token,
      bind: async (host) => {
        const result = await agentDevices().updateOne(
          { ...filter, 'box.engineHost': { $exists: false } },
          { $set: { 'box.engineHost': host } },
        )

        if (!result.matchedCount) throw failed()
      },
      joined: async () => {
        if (!(await waitForPresence(userId, deviceId, 180_000))) throw failed()
      },
    },
  )
}
