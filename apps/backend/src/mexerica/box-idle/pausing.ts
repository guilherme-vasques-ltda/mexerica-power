// A computer about to pause says so on its row, which every server reads before it starts a turn
// there. A message then waits in the queue, which wakes the computer, instead of going down a
// connection that stops answering.
import { setTimeout as sleep } from 'node:timers/promises'

import { agentDevices, getAgentDevice } from '@/lib/agent/devices/store'

import type { AgentDevice, AgentDeviceBox } from '@/lib/agent/devices/store'

/** A mark this old was left by a server that stopped halfway, and holds nothing back. */
const PAUSING_MS = 2 * 60_000

export const isPausing = (
  box: Pick<AgentDeviceBox, 'pausingAt'> | undefined,
  now = Date.now(),
): boolean => box?.pausingAt !== undefined && now - box.pausingAt.getTime() < PAUSING_MS

/** One being paused is as good as offline for a new turn, which then queues and wakes it. */
export const holdsTurns = (box: Pick<AgentDeviceBox, 'pausingAt'> | undefined, purpose: string) =>
  purpose === 'transport' && isPausing(box)

export async function markPausing(
  { userId, deviceId }: Pick<AgentDevice, 'userId' | 'deviceId'>,
  at: Date | undefined,
): Promise<void> {
  await agentDevices().updateOne(
    { userId, deviceId, box: { $exists: true } },
    at ? { $set: { 'box.pausingAt': at } } : { $unset: { 'box.pausingAt': '' } },
  )
}

/** Waits for a pause under way to end, so what follows sees whether the computer sleeps. */
export async function pauseOver(userId: string, deviceId: string): Promise<void> {
  while (isPausing((await getAgentDevice(userId, deviceId))?.box)) await sleep(1_000)
}
