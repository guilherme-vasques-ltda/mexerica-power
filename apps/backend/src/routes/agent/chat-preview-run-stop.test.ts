import '@/routes/agent'

import { expect, test } from 'bun:test'

import { useRedis } from '@/lib/test/doubles/redis'

useRedis({ redisEnabled: () => false })

const { createPreviewRunState } = await import('./chat-preview-run')
const { createAgentRun, registerAgentRun } = await import('./run-registry')
const { stopConversationTurn } = await import('./run-cancel')
const { getLocalActiveAgentRun } = await import('@/lib/agent/run-admission')

test('a Stop that arrives while the turn is still being saved stops the turn', async () => {
  const run = createAgentRun('u1', 'conv-stop', 'st-stop', {
    requestId: 'req-stop',
    userId: 'u1',
    sessionId: 'conv-stop',
    streamId: 'st-stop',
    route: '/agent/chat',
    method: 'POST',
  })

  registerAgentRun(run)
  // The Stop lands before the turn reaches its runtime: the run is accepted, its turn not started.
  await stopConversationTurn({ userId: 'u1', sessionId: 'conv-stop' } as never).catch(() => null)
  expect(run.abortController.signal.aborted).toBe(true)

  const state = createPreviewRunState({ run, userId: 'u1', sessionId: 'conv-stop' })

  expect(state.signal.aborted).toBe(true)
})

test('a card answered as its turn ends opens no run that nobody would close', () => {
  const run = createAgentRun('u1', 'conv-late', 'st-late', {
    requestId: 'req-late',
    userId: 'u1',
    sessionId: 'conv-late',
    streamId: 'st-late',
    route: '/agent/chat',
    method: 'POST',
  })

  registerAgentRun(run)
  const state = createPreviewRunState({ run, userId: 'u1', sessionId: 'conv-late' })

  state.onPause({ waitId: 'w', kind: 'tool-approval' } as never)
  state.finish()
  expect(state.onResume({ streamId: 'st-next', payload: {}, resolvedAt: 1 } as never)).toBe(false)
  expect(state.current()).toBe(run)
  expect(getLocalActiveAgentRun('u1', 'conv-late')).toBeNull()
})

test('a finished turn stops following its run, which is kept for an hour', () => {
  const run = createAgentRun('u1', 'conv-over', 'st-over', {
    requestId: 'req-over',
    userId: 'u1',
    sessionId: 'conv-over',
    streamId: 'st-over',
    route: '/agent/chat',
    method: 'POST',
  })

  registerAgentRun(run)
  const state = createPreviewRunState({ run, userId: 'u1', sessionId: 'conv-over' })

  state.finish()
  run.abortController.abort()
  expect(state.signal.aborted).toBe(false)
})
