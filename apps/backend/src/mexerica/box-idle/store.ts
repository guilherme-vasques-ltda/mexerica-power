import { subscribedTeams } from '@/lib/agent/devices/box-free-sweep'
import { freeAllowance } from '@/lib/agent/devices/box-free'
import { agentDevices } from '@/lib/agent/devices/store'

import type { AgentDevice, AgentDeviceBox } from '@/lib/agent/devices/store'

export type IdleDevice = AgentDevice & { box: AgentDeviceBox & { sandboxId: string } }

/** The computers on the teams' own accounts that may pause by themselves. */
export async function idleDevices(): Promise<IdleDevice[]> {
  return (await agentDevices()
    .find({
      'box.provider': 'instabox',
      'box.accountId': { $exists: true },
      'box.sandboxId': { $exists: true },
      $or: [{ 'box.idleMinutes': { $gt: 0 } }, { 'box.idleNoticeAt': { $exists: true } }],
    })
    .toArray()) as IdleDevice[]
}

/**
 * The computers on a plan, on the deployment's account. A free one keeps its own rule
 * (box-free-sweep), and one on the team's account keeps the choice its manager made.
 */
export async function planDevices(): Promise<IdleDevice[]> {
  const devices = (await agentDevices()
    .find({
      'box.provider': 'instabox',
      'box.accountId': { $exists: false },
      'box.sandboxId': { $exists: true },
    })
    .toArray()) as IdleDevice[]

  if (!freeAllowance()) return devices
  const onPlan = await subscribedTeams([...new Set(devices.map(({ box }) => box.teamId))])

  return devices.filter(({ box }) => onPlan.has(box.teamId))
}

/** Saves what the sweep noticed. `undefined` removes the field. */
export async function noteIdle(
  { userId, deviceId }: Pick<AgentDevice, 'userId' | 'deviceId'>,
  notes: Partial<Pick<AgentDeviceBox, 'servedAt' | 'unseen'>>,
): Promise<void> {
  const entries = (Object.entries(notes) as [string, unknown][]).map(
    ([key, value]) => [`box.${key}`, value] as const,
  )
  const kept = entries.filter(([, value]) => value !== undefined)
  const gone = entries.filter(([, value]) => value === undefined)

  await agentDevices().updateOne(
    { userId, deviceId, box: { $exists: true } },
    {
      ...(kept.length ? { $set: Object.fromEntries(kept) } : {}),
      ...(gone.length ? { $unset: Object.fromEntries(gone.map(([key]) => [key, ''])) } : {}),
    },
  )
}

export async function setIdleMinutes(
  userId: string,
  deviceId: string,
  minutes: number,
): Promise<boolean> {
  const result = await agentDevices().updateOne(
    { userId, deviceId, 'box.accountId': { $exists: true } },
    {
      $set: { 'box.idleMinutes': minutes, updatedAt: new Date() },
      $unset: { 'box.idleNoticeAt': '' },
    },
  )

  return result.matchedCount > 0
}

/** Starts the notice of a computer from before the rule, once, when its manager's app can show it. */
export async function startIdleNotice(device: AgentDevice, at = new Date()): Promise<AgentDevice> {
  const { box, userId, deviceId } = device

  if (!box?.accountId || box.idleMinutes !== undefined || box.idleNoticeAt) return device
  await agentDevices().updateOne(
    {
      userId,
      deviceId,
      'box.accountId': { $exists: true },
      'box.idleMinutes': { $exists: false },
      'box.idleNoticeAt': { $exists: false },
    },
    { $set: { 'box.idleNoticeAt': at } },
  )

  return { ...device, box: { ...box, idleNoticeAt: at } }
}
