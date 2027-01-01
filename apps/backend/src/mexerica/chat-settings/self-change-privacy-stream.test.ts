import '@/routes/agent'

import { expect, test } from 'bun:test'

import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useRedis } from '@/lib/test/doubles/redis'

const mirrored: string[] = []

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useAgentRunStore({
  mirrorAgentRunFrame: (_userId: string, _sessionId: string, _streamId: string, frame: string) => {
    mirrored.push(frame)
  },
})

const { appendAgentRunFrame } = await import('@/routes/agent/run-frames')
const { createAgentRun } = await import('@/routes/agent/run-registry')
const { handleExistingRun } = await import('@/routes/agent/chat-resume')

const brief = 'New private brief.'
const frame = (payload: Record<string, unknown>) => `data: ${JSON.stringify(payload)}\n\n`

// A teammate who only reads the Bot's chat resumes its live run: the stream replays the frames
// the run kept, so what the owner's Bot sent to update_self must not be among them.
test("a reader resuming a Bot's run sees its update_self call without the instructions", async () => {
  const run = createAgentRun('owner', 'bot-chat', 'stream-self')
  const args = { name: 'Release Lead', instructions: brief }

  appendAgentRunFrame(
    run,
    frame({ type: 'tool-input-start', toolCallId: 'a', toolName: 'update_self' }),
  )
  appendAgentRunFrame(
    run,
    frame({
      type: 'tool-input-delta',
      toolCallId: 'a',
      inputTextDelta: '{"instructions":"New private',
    }),
  )
  appendAgentRunFrame(
    run,
    frame({ type: 'tool-input-available', toolCallId: 'a', toolName: 'update_self', input: args }),
  )
  appendAgentRunFrame(
    run,
    frame({
      type: 'tool-input-available',
      toolCallId: 'b',
      toolName: 'mcp__nuphos__update_self',
      input: JSON.stringify(args),
    }),
  )
  appendAgentRunFrame(
    run,
    frame({
      type: 'tool-output-available',
      toolCallId: 'b',
      output: { changes: { instructions: { from: 'Old private brief.', to: brief } } },
    }),
  )
  appendAgentRunFrame(
    run,
    frame({
      type: 'tool-input-available',
      toolCallId: 'c',
      toolName: 'Bash',
      input: { command: 'echo hi' },
    }),
  )
  appendAgentRunFrame(run, frame({ type: 'finish' }))
  run.done = true

  const resumed = handleExistingRun(run, {
    requestId: 'r',
    userId: 'teammate',
    runOwnerUserId: 'owner',
    sessionId: 'bot-chat',
    teamId: 'team',
    streamId: 'stream-self',
    readOnlyResume: true,
    body: { id: 'bot-chat', resume: true, resumeFrom: 0 },
  } as never)
  const replay = await resumed!.text()

  expect(replay).not.toContain('private')
  expect(mirrored.join('')).not.toContain('private')
  expect(replay).toContain('"toolName":"update_self","input":{"name":"Release Lead"}')
  expect(replay).toContain('"command":"echo hi"')
})
