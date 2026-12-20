// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, mock, test } from 'bun:test'

import { streamAgentRunResponse } from '@/routes/agent/run-stream'

import { createIdleReplay } from './replay'
import { relieveIdleRun } from './sweeper'

import type { AgentRun } from '@/routes/agent/types'

const cutoff = 15
const frames = [
  'data: {"type":"phase","phase":"connecting"}\n\n',
  `data: ${JSON.stringify({ type: 'text', text: 'Mensagem de teste 🍊 '.repeat(1200) })}\n\n`,
  'data: {"type":"atlas-stream-done"}\n\n',
]

function setup() {
  const idleReplay = createIdleReplay()

  idleReplay.read().push(...frames)
  idleReplay.persisted = true
  const run: AgentRun = {
    key: 'owner:reply',
    streamId: 'reply',
    sessionId: 'conversation',
    userId: 'owner',
    done: true,
    createdAt: 1,
    lastAccessAt: cutoff,
    lastFrameAt: 10,
    subscribers: new Set(),
    abortController: new AbortController(),
    releaseOwnership: () => undefined,
    idleReplay,
    get frames() {
      return idleReplay.read()
    },
  }
  const deps = {
    idle: mock(() => Promise.resolve(true)),
    clear: mock(() => Promise.resolve(true)),
    waiting: mock(() => Promise.resolve(false)),
    current: mock(() => true),
  }

  return { run, idleReplay, deps }
}

test('compresses only the saved replay, preserving ordered SSE and legacy resume offsets', async () => {
  const { run, idleReplay, deps } = setup()
  const warm = run.frames
  const stats = await relieveIdleRun(run, cutoff, deps)

  expect(stats?.items).toBe(frames.length)
  expect(stats?.estimatedBytes).toBeGreaterThan(20_000)
  expect(idleReplay.candidate()).toBe(false)
  expect(deps.clear).toHaveBeenCalledTimes(2)
  const resumed = await streamAgentRunResponse(run, 1).text()

  expect(resumed).toBe(`: atlas-heartbeat\n\n${frames.slice(1).join('')}`)
  expect(run.frames).toEqual(warm)
  expect(run.frames).not.toBe(warm)
  expect(run.sessionId).toBe('conversation')
  expect(run.streamId).toBe('reply')
  expect(await relieveIdleRun(run, cutoff, deps)).toBeUndefined()
})

test('leaves active, recently accessed, unsaved, subscribed, or decision-pending runs untouched', async () => {
  const { run, deps, idleReplay } = setup()

  run.done = false
  expect(await relieveIdleRun(run, cutoff, deps)).toBeUndefined()
  run.done = true
  run.lastAccessAt = cutoff + 1
  expect(await relieveIdleRun(run, cutoff, deps)).toBeUndefined()
  run.lastAccessAt = cutoff
  idleReplay.persisted = false
  expect(await relieveIdleRun(run, cutoff, deps)).toBeUndefined()
  idleReplay.persisted = true
  run.subscribers.add({ poke: () => undefined })
  expect(await relieveIdleRun(run, cutoff, deps)).toBeUndefined()
  run.subscribers.clear()
  run.awaitingDecision = 'approval'
  expect(await relieveIdleRun(run, cutoff, deps)).toBeUndefined()
  run.awaitingDecision = undefined
  run.awaitingAuthorization = true
  expect(await relieveIdleRun(run, cutoff, deps)).toBeUndefined()
  expect(deps.idle).not.toHaveBeenCalled()
})

test('keeps replay when runtime approval is pending', async () => {
  const { run, deps } = setup()

  deps.waiting.mockResolvedValue(true)
  expect(await relieveIdleRun(run, cutoff, deps)).toBeUndefined()
  expect(run.idleReplay?.candidate()).toBe(true)
})

test('skips if shared admission is busy or a move starts during compression', async () => {
  const { run, deps } = setup()

  deps.clear.mockResolvedValueOnce(false)
  expect(await relieveIdleRun(run, cutoff, deps)).toBeUndefined()
  deps.idle.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
  expect(await relieveIdleRun(run, cutoff, deps)).toBeUndefined()
  deps.clear.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
  expect(await relieveIdleRun(run, cutoff, deps)).toBeUndefined()
  expect(run.idleReplay?.candidate()).toBe(true)
})

test('does not cool again after a reader attaches while admission is checked', async () => {
  const { run, deps } = setup()

  deps.clear.mockResolvedValueOnce(true).mockImplementationOnce(() => {
    run.lastAccessAt = cutoff + 1

    return Promise.resolve(true)
  })
  expect(await relieveIdleRun(run, cutoff, deps)).toBeUndefined()
  expect(run.idleReplay?.candidate()).toBe(true)
})
