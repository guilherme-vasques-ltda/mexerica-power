// Enter the routes/agent module graph through its barrel first, as its own tests do.
import '@/routes/agent'

import { expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useBergaRunCrashHook } from '@/lib/test/doubles/berga-run-crash-hook'

import type { AgentRun } from '@/routes/agent/types'

// An interrupted preview turn reports its cause to Berga (MEP-715).
const ends: unknown[][] = []

useBergaRunCrashHook({
  noteBergaRunEnd: (...args: unknown[]) => {
    ends.push(args)
  },
})
useAgentDb({
  appendTranscriptMessages: async (args) => ({
    isNew: false,
    count: args.messages.length,
    lastIndex: args.messages.length - 1,
  }),
  getConversationMessages: async () => [],
})

const { persistInterruptedPreviewTurn } = await import('@/routes/agent/chat-preview-finish')

const turn = (aborted: boolean, error: unknown) =>
  persistInterruptedPreviewTurn({
    run: {
      trace: undefined,
      streamId: 'stream',
      abortController: { signal: { aborted } },
    } as unknown as AgentRun,
    sessionId: 'task-1',
    teamId: 't',
    userId: 'u',
    messages: [],
    firstMessage: 'start',
    locale: 'en-US',
    provider: 'test',
    text: '',
    reasoning: '',
    toolSteps: [],
    finalStepStart: 0,
    steered: [],
    error,
    emit: () => {},
  })

test('a run that died reports an error; a cancelled one reports a cancel', async () => {
  await turn(false, new Error('the agent process exited'))
  await turn(true, new Error('aborted'))
  expect(ends).toEqual([
    [{ userId: 'u', teamId: 't', sessionId: 'task-1' }, 'error'],
    [{ userId: 'u', teamId: 't', sessionId: 'task-1' }, 'cancelled'],
  ])
})
