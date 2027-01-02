// The Agents of a computer bought with the Cloud plan share one user there, so a command of one
// person's Agent reaches what the others keep. Its terminal is for the Agents of whoever manages
// the computer: with one person that is everyone, and the next person in does not get it.
import { allows, deviceAccess } from '@/lib/agent/devices/box-access'
import { usableConversationComputer } from '@/lib/agent/devices/conversation-computer'
import { agentConversations } from '@/lib/agent/db/shared'
import { runsNativeShell } from '@/mexerica/command-guard/native-call'

import { SHARED_TERMINAL_COPY } from './shared-terminal-copy'

import type { AgentDevice } from '@/lib/agent/devices/store'
import type { NativeCall } from '@/mexerica/command-guard/native-call'
import type { SupportedLanguage } from '@/mexerica/error-copy'

export const sharedTerminalText = (language: SupportedLanguage) => SHARED_TERMINAL_COPY[language]

/** Whether this person's Agents may not run commands there. Null is a computer they lost. */
export const closedTerminal = (
  device: AgentDevice | null | undefined,
  userId: string,
  teamId: string | undefined,
): boolean =>
  device === null ||
  (device?.box?.provider === 'stock' && !allows(deviceAccess(device, userId, teamId), 'manage'))

async function terminalIsClosed(sessionId: string): Promise<boolean> {
  const conversation = await agentConversations().findOne(
    { sessionId },
    { projection: { userId: 1, teamId: 1, runtimeId: 1, kind: 1 } },
  )

  if (!conversation) return false
  const device = await usableConversationComputer(conversation, conversation.userId)

  return closedTerminal(device, conversation.userId, conversation.teamId)
}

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
