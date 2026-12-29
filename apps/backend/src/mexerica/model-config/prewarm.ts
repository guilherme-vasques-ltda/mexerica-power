import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { getAgentDevice } from '@/lib/agent/devices/store'

import type { AgentConversation } from '@/lib/agent/db'

// Opening an older chat is mostly just reading it, so only writing in one restores its agent.
const PREWARM_WINDOW_MS = 3 * 60 * 60 * 1000

/** Use keeps a Box running, and a running Box bills, so writing warms only a person's computer. */
async function onPersonsComputer(runtimeId: string | undefined): Promise<boolean> {
  const ref = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined
  const device = ref && (await getAgentDevice(ref.userId, ref.deviceId))

  return Boolean(device && !device.box)
}

/** Whether to restore a reaped agent when its owner opens the chat or, with `writing`, types in it. */
export async function shouldPrewarm(
  conversation: Pick<AgentConversation, 'userId' | 'lastActiveAt' | 'runtimeId'>,
  viewerUserId: string | undefined,
  writing = false,
  now = Date.now(),
): Promise<boolean> {
  if (viewerUserId !== conversation.userId) return false
  if (writing) return await onPersonsComputer(conversation.runtimeId)

  return now - new Date(conversation.lastActiveAt).getTime() < PREWARM_WINDOW_MS
}

// Less than the 5 s the Desktop gives a send to start answering.
const SETTLE_MS = 3_000
const underWay = new Map<string, Promise<void>>()

/** Runs a chat's prewarm, one at a time; `prewarm` reports its own failure. */
export function runPrewarm(sessionId: string, prewarm: () => Promise<void>): void {
  if (underWay.has(sessionId)) return
  underWay.set(
    sessionId,
    prewarm().finally(() => underWay.delete(sessionId)),
  )
}

/**
 * Lets a prewarm under way end before a send asks if the agent is free: until then the runtime
 * says it is busy, and the message would wait in the queue for a turn that does not exist.
 */
export async function prewarmSettled(sessionId: string): Promise<void> {
  const prewarm = underWay.get(sessionId)

  if (prewarm) await Promise.race([prewarm, Bun.sleep(SETTLE_MS)])
}
