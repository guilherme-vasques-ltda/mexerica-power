// A cloud computer that sleeps keeps its disk, so its person opening a file there starts it, as a
// message of theirs does, and its idle time puts it back to sleep. Only the routes a person's app
// calls ask for it: work that tries again by itself would start one that cannot join each time.
import { getReadableConversation } from '@/lib/agent/db'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { resolveLocalRuntimeEndpoint } from '@/lib/claude-code-preview/local-runtime-catalog'

import { wakeCloudComputer } from './place'

import type { CloudWorkDeps } from './deps'

/** Under the 20 seconds an app waits for a file; still starting then, the next try finds it on. */
const TRIES = 24
const WAIT_MS = 500

type FileRequest = { teamId: string; userId: string; runtimeId: string; sessionId: string }

/** Whether its agent can be asked for a file, a little after the computer connects. */
const agentReady = ({ teamId, userId, runtimeId }: FileRequest) =>
  resolveLocalRuntimeEndpoint(teamId, runtimeId, userId, 'control').then(
    () => true,
    () => false,
  )

/** Only for a conversation of theirs that runs there; refused, it says why, as a send does. */
export async function wakeForFiles(
  request: FileRequest,
  deps: CloudWorkDeps,
  ready: (request: FileRequest) => Promise<boolean> = agentReady,
): Promise<void> {
  const { teamId, userId, runtimeId, sessionId } = request
  const ref = parseLocalRuntimeId(runtimeId)

  if (ref?.userId !== userId || (await deps.usedAt(userId, ref.deviceId)) !== undefined) return
  const device = await getAgentDevice(userId, ref.deviceId)

  if (device?.cloudWork?.teamId !== teamId) return
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (conversation?.userId !== userId || conversation.runtimeId !== runtimeId) return
  if (!(await wakeCloudComputer(device, deps, deps.now()))) return
  for (let tries = 0; tries < TRIES; tries += 1) {
    if ((await deps.usedAt(userId, ref.deviceId)) !== undefined && (await ready(request))) return
    await deps.wait(WAIT_MS)
  }
}
