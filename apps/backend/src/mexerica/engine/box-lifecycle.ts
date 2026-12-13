import { config } from '@/config'
import { issueDeviceJoinToken } from '@/lib/agent/devices/join-tokens'
import { waitForPresence } from '@/lib/agent/devices/presence'
import { agentDevices } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'

import { enrollIsolatedBox, resumeIsolatedBox } from './box-provision'

import type { AgentDeviceBox } from '@/lib/agent/devices/store'
import type { Sandbox } from '@insforge/instabox-sdk'

type Device = { userId: string; deviceId: string; label: string; box: AgentDeviceBox }
const failed = () => new AppError(503, 'box_unavailable', 'Isolated computer unavailable')

export async function suspendEngine(device: Device) {
  const host = device.box.engineHost

  if (!host || device.box.credentialScope !== 'engine-restricted') return
  const result = await agentDevices().updateOne(
    {
      userId: device.userId,
      deviceId: device.deviceId,
      'box.engineHost.installationId': host.installationId,
    },
    { $set: { 'box.engineHost.active': false } },
  )

  if (!result.matchedCount) throw failed()
}

export async function startIsolatedBox(
  device: Device,
  machine: Sandbox,
  apiUrl: string,
  stage: 'create' | 'resume',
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
  const execute = async (command: string, stdin?: string) => {
    const result = await machine.commands
      .run(command, { stdin, timeoutMs: 30_000, cwd: '/' })
      .catch(() => {
        throw failed()
      })

    if (result.timedOut || result.truncated) throw failed()

    return { exitCode: result.exitCode, stdout: result.stdout }
  }
  const activate = async (id: string, publicKey?: string) => {
    const result = await agentDevices().updateOne(
      { ...filter, 'box.engineHost.installationId': id, credentialHash: { $exists: true } },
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
      { ...filter, 'box.engineHost.installationId': id },
      { $set: { 'box.engineHost.active': false } },
    )
  }

  if (stage === 'resume') {
    if (!box.engineHost?.publicKey) throw failed()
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
