// A cloud computer that sleeps keeps its disk, so opening a file there starts it, as a message does.
// Its idle time puts it back to sleep.
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { getAgentDevice } from '@/lib/agent/devices/store'

import { wakeCloudComputer } from './place'

import type { CloudWorkOwner } from './computer'
import type { CloudWorkDeps } from './deps'

/** Under the 20 seconds an app waits for a file; still starting then, the next try finds it on. */
const TRIES = 24
const WAIT_MS = 500

/** Only its own person in its own team wakes it; refused, it says why, as a send does. */
export async function wakeForFiles(
  runtimeId: string,
  { teamId, userId }: Omit<CloudWorkOwner, 'workId'>,
  deps: CloudWorkDeps,
  /** Whether its agent can be asked for a file, a little after the computer connects. */
  ready: () => Promise<boolean>,
): Promise<void> {
  const ref = parseLocalRuntimeId(runtimeId)

  if (ref?.userId !== userId || (await deps.usedAt(userId, ref.deviceId)) !== undefined) return
  const device = await getAgentDevice(userId, ref.deviceId)

  if (device?.cloudWork?.teamId !== teamId) return
  if (!(await wakeCloudComputer(device, deps, deps.now()))) return
  for (let tries = 0; tries < TRIES; tries += 1) {
    if ((await deps.usedAt(userId, ref.deviceId)) !== undefined && (await ready())) return
    await deps.wait(WAIT_MS)
  }
}
