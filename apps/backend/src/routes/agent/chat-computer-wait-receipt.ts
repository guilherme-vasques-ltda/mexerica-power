// Mexerica (MEP-796): a held send its runtime confirms it took, after the acknowledgement was
// lost, goes into its conversation exactly as an acknowledged turn would have stored it.
import { configureComputerWaitReceipts } from '@/mexerica/computer-wait/receipts'

import { getFirstUserMessage, persistAcceptedConversationTurn } from './transcript'

import type { ComputerWait } from '@/mexerica/computer-wait/store'

async function persistAccepted(wait: ComputerWait): Promise<void> {
  const chat = wait.item?.chat

  if (!chat) return
  await persistAcceptedConversationTurn({
    sessionId: wait.sessionId,
    userId: wait.ownerUserId,
    teamId: wait.teamId,
    messages: [chat.message],
    firstMessage: getFirstUserMessage([chat.message]),
    locale: chat.locale,
    credentialAccess: undefined,
    source: 'app',
    runtimeId: wait.runtimeId,
    ...(wait.runtimeLabel ? { runtimeLabel: wait.runtimeLabel } : {}),
  })
}

export function setupComputerWaitReceipts(): void {
  configureComputerWaitReceipts({ persistAccepted })
}
