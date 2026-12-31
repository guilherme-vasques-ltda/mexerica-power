// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A person leaves or closes a browser tab an agent put on their screen (local_browser
// show): they hand the browser back, and the agent is woken to carry on, as an
// answer to its question wakes it. It reads the page itself to see how far they got.
import { randomUUID } from 'node:crypto'

import { logError } from '@/lib/observability'

import { systemSender } from './message-metadata'

import type { AgentConversation } from './db'

const SENDER = 'nuphos:browser'

/** The wake event's body: which tab, and what to do with it. */
export const handBackNotice = (tab: number | string) =>
  typeof tab === 'string'
    ? `The person handed back Chrome tab ${tab}. Use chrome_read with this tab handle to see the current page. If you were not waiting on them there, end your turn without a reply.`
    : `The person returned control or left the browser preview (tab ${String(tab)}). ` +
      'List your tabs. If the tab is still open and available, use look to read the page again and verify the origin, account and outcome before continuing. A return alone confirms no result. Never repeat an uncertain submission. If you were not waiting on them there, end your turn without a reply.'

/**
 * Wakes the conversation with the notice, or queues it behind the turn that runs.
 * The turn runs as the person who handed the browser back.
 */
export async function wakeOnHandBack(
  conversation: AgentConversation,
  teamId: string,
  tab: number | string,
  actorUserId: string,
): Promise<void> {
  const { startConversationTurn } = await import('./conversation-turn')
  const { run } = await startConversationTurn(
    {
      userId: conversation.userId,
      actorUserId,
      teamId,
      targetSessionId: conversation.sessionId,
      messageId: randomUUID(),
      locale: conversation.metadata?.locale ?? 'en-US',
    },
    conversation,
    handBackNotice(tab),
    'agent.resource',
    systemSender(SENDER, 'Nuphos'),
  )

  run.catch((error: unknown) => {
    logError('agent.browser.hand_back_turn_failed', error, {
      session_id: conversation.sessionId,
    })
  })
}
