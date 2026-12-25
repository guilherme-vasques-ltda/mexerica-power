import { expect, mock, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'

import type { PromptTurnArgs } from '@/lib/claude-code-preview/prompt-turn-args'
import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

const consume = mock(async () => true)

useAgentDb({ consumeConversationRetracted: consume })

const { promptLead } = await import('@/lib/claude-code-preview/prompt-lead')

// Codex reads a command only in the first block of the prompt.
test('a compaction goes with nothing ahead of it, and keeps pending notices for the next message', async () => {
  const lead = await promptLead(
    { conversationId: 'c', teamId: 't', endpoint: { provider: 'codex' } } as TeamSession,
    { compaction: {}, message: 'context', text: '/compact' } as PromptTurnArgs,
    false,
    false,
  )

  expect(lead).toEqual({ lead: '' })
  expect(consume).not.toHaveBeenCalled()
})
