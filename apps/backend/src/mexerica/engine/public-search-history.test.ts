import { expect, spyOn, test } from 'bun:test'

import * as db from '@/lib/agent/db'
import { systemSender } from '@/lib/agent/message-metadata'
import { readTurnHistory } from '@/lib/agent/turn-history'
import { IDLE_COMPACTION_SOURCE } from '@/mexerica/idle-compaction/policy'
import { turnInputMessages } from '@/routes/agent/turn-start-frame'

import { publicSearchNoticeId } from './public-search-notice'

test('a stored search notice without a reply cannot restart or block the next turn', async () => {
  const previous = { role: 'assistant', messageId: 'previous' }
  const notice = {
    role: 'user',
    messageId: 'search',
    metadata: systemSender(publicSearchNoticeId('channel', 'search'), 'Anthropic'),
  }
  const stored = [previous, notice]
  const history = spyOn(db, 'getConversationWithMessages').mockResolvedValue({
    conversation: { userId: 'owner' },
    messages: stored,
  } as never)

  try {
    for (const source of ['agent.thread', IDLE_COMPACTION_SOURCE]) {
      const prior = await readTurnHistory(
        { targetSessionId: 'bot', userId: 'owner', teamId: 'team' },
        [],
        source,
      )
      const next = { role: 'user', text: source === 'agent.thread' ? 'Hello' : '/compact' }

      expect(prior?.messages.map(({ messageId }) => messageId)).toEqual([previous.messageId])
      expect(turnInputMessages([...(prior?.messages ?? []), next])).toEqual([next])
      expect(stored).toEqual([previous, notice])
    }
  } finally {
    history.mockRestore()
  }
})
