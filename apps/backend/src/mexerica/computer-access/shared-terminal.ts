// The Agents of a computer bought with the Cloud plan share one user there, so a command of one
// person's Agent reaches what the others keep. Its terminal is for the Agents of whoever manages
// the computer: with one person that is everyone, and the next person in does not get it.
import { allows, deviceAccess } from '@/lib/agent/devices/box-access'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { agentConversations } from '@/lib/agent/db/shared'
import { runsNativeShell } from '@/mexerica/command-guard/native-call'

import { SHARED_TERMINAL_COPY } from './shared-terminal-copy'

import type { AgentDevice } from '@/lib/agent/devices/store'
import type { NativeCall } from '@/mexerica/command-guard/native-call'
import type { SupportedLanguage } from '@/mexerica/error-copy'

export const sharedTerminalText = (language: SupportedLanguage) => SHARED_TERMINAL_COPY[language]

/** Whether this person's Agents may not run commands there, as when they lost the computer. */
export const closedTerminal = (
  device: AgentDevice | null,
  userId: string,
  teamId: string | undefined,
): boolean =>
  device?.box?.provider === 'stock' && !allows(deviceAccess(device, userId, teamId), 'manage')

/** The person this conversation's Agent belongs to, when they do not manage the bought computer. */
export async function closedFor(sessionId: string): Promise<string | undefined> {
  const conversation = await agentConversations().findOne(
    { sessionId },
    { projection: { userId: 1, teamId: 1, runtimeId: 1 } },
  )

  const ref = conversation?.runtimeId ? parseLocalRuntimeId(conversation.runtimeId) : undefined

  if (!conversation || !ref) return undefined

  return closedTerminal(
    await getAgentDevice(ref.userId, ref.deviceId),
    conversation.userId,
    conversation.teamId,
  )
    ? conversation.userId
    : undefined
}

export const terminalIsClosed = async (sessionId: string): Promise<boolean> =>
  (await closedFor(sessionId)) !== undefined

/** Read at every command, so who joins, leaves or stops managing counts in a turn under way. */
export async function refuseSharedTerminal(
  sessionId: string,
  call: { name: string | null; input: unknown },
  native: NativeCall,
  closed = terminalIsClosed,
): Promise<boolean> {
  return (
    runsNativeShell(call.name, call.input, native) && (await closed(sessionId).catch(() => true))
  )
}
