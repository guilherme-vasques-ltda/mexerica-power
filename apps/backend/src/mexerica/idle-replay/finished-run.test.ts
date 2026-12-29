// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import '@/routes/agent'

import { expect, test } from 'bun:test'
import { setImmediate } from 'node:timers/promises'

import { useRedis } from '@/lib/test/doubles/redis'

useRedis({ redisEnabled: () => false, withRedis: () => Promise.resolve(null) })

const { appendAgentRunDone, appendAgentRunFrame, appendAgentRunTurnComplete, finishAgentRun } =
  await import('@/routes/agent/run-frames')
const { agentRuns, createAgentRun, registerAgentRun } = await import('@/routes/agent/run-registry')
const { streamAgentRunResponse } = await import('@/routes/agent/run-stream')
const { relieveFinishedRun } = await import('./sweeper')

const frame = (payload: object) => `data: ${JSON.stringify(payload)}\n\n`
const shot = 'A'.repeat(300_000)
const snapshot = { type: 'runtime-state', snapshot: { commands: [shot] } }
const tail = {
  type: 'atlas-transcript-tail',
  messagesFirstIndex: 0,
  messages: [
    { id: 'reply', role: 'assistant', parts: [{ type: 'text', text: 'Feito 🍊 '.repeat(9000) }] },
  ],
}
let streams = 0

function turn() {
  const run = createAgentRun('owner', 'conversation', `finished-${String(streams++)}`)

  registerAgentRun(run)
  appendAgentRunFrame(run, frame({ type: 'text-delta', id: '0', delta: 'Olá' }))
  appendAgentRunFrame(run, frame({ type: 'tool-output-available', toolCallId: 't', output: shot }))
  appendAgentRunFrame(run, frame(snapshot))
  appendAgentRunFrame(run, frame(tail))

  return run
}

function end(run: ReturnType<typeof turn>, saved = true) {
  run.idleReplay!.persisted = saved
  appendAgentRunTurnComplete(run)
  appendAgentRunDone(run)
  finishAgentRun(run)
}

const parse = (body: string) =>
  body
    .split('\n\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice('data: '.length)) as Record<string, unknown>)

test('a client that dropped as the turn ended resumes with every frame whole', async () => {
  const run = turn()
  const reader = streamAgentRunResponse(run).body!.getReader()

  await reader.read()
  await reader.cancel()
  end(run)
  const full = [...run.frames]
  const relief = relieveFinishedRun(run, 300)

  await Bun.sleep(200)
  expect(parse(await streamAgentRunResponse(run, 1).text())).toEqual(parse(full.slice(1).join('')))
  // Reading starts the wait again.
  await Bun.sleep(200)
  expect(run.frames).toEqual(full)
  await relief
  expect(run.idleReplay!.candidate()).toBe(false)
  agentRuns.delete(run.key)
})

test('after the wait a saved turn is packed, and a client still resumes at its cursor', async () => {
  const run = turn()
  const reader = streamAgentRunResponse(run).body!.getReader()

  await reader.read()
  await reader.cancel()
  end(run)
  const full = [...run.frames]

  await relieveFinishedRun(run, 0)
  expect(run.idleReplay!.candidate()).toBe(false)
  const resumed = parse(await streamAgentRunResponse(run, 1).text())

  expect(run.frames).toHaveLength(full.length)
  expect(resumed).toHaveLength(full.length - 1)
  expect(resumed[0]).toEqual({
    type: 'tool-output-available',
    toolCallId: 't',
    output: { omitted: true, bytes: shot.length + 2 },
  })
  // The transcript brings back neither of these.
  expect(resumed.slice(1)).toEqual(parse(full.slice(2).join('')))
  expect(resumed.at(-1)).toEqual({ type: 'atlas-stream-done' })
  agentRuns.delete(run.key)
})

test('a client that comes back while a turn is being trimmed stops it', async () => {
  const run = turn()

  for (let i = 0; i < 9; i++)
    appendAgentRunFrame(
      run,
      frame({ type: 'tool-output-available', toolCallId: `${i}`, output: shot }),
    )
  end(run)
  const full = [...run.frames]
  const relief = relieveFinishedRun(run, 0)

  while (run.frames[1] === full[1]) await setImmediate()
  streamAgentRunResponse(run)
  await relief
  expect(run.frames.at(-4)).toBe(full.at(-4)!)
  expect(run.idleReplay!.candidate()).toBe(true)
  agentRuns.delete(run.key)
})

test('a slow reader attached as the turn ends still gets every frame whole', async () => {
  const run = turn()
  const response = streamAgentRunResponse(run)

  end(run)
  const full = [...run.frames]

  await relieveFinishedRun(run, 0)
  expect(parse(await response.text())).toEqual(parse(full.join('')))
  agentRuns.delete(run.key)
})

test('a turn that was not saved, or still waits on a decision, keeps its full frames', async () => {
  const unsaved = turn()
  const waiting = turn()

  waiting.awaitingDecision = 'approval'
  end(unsaved, false)
  end(waiting)
  const full = [unsaved, waiting].map((run) => ({ run, frames: run.frames, copy: [...run.frames] }))

  await Promise.all([unsaved, waiting].map((run) => relieveFinishedRun(run, 0)))
  for (const { run, frames, copy } of full) {
    expect(run.frames).toBe(frames)
    expect(run.frames).toEqual(copy)
    agentRuns.delete(run.key)
  }
})
