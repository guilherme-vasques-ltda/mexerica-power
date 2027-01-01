import { expect, mock, test } from 'bun:test'

import { ENGINE } from '@/mexerica/engine/report'
import { ownAiAnswer } from '@/mexerica/own-ai-answer'

import type { ToollessClient, ToollessQuestion } from '@/mexerica/own-ai-answer'

const engine = {
  agentCapabilities: {
    _meta: {
      'dev.openab/permissionRelay': true,
      'dev.openab/sessionAuthority': 2,
      'ai.mexerica/toollessTurn': 1,
    },
  },
}
const base: ToollessQuestion = {
  provider: ENGINE,
  endpoint: { url: 'ws://runtime.invalid/acp', authKey: 'fixture', provider: ENGINE },
  system: 'Write.',
  text: 'Read.',
  maxChars: 100,
  timeoutMs: 1000,
  signal: new AbortController().signal,
}

function client(prompt: ToollessClient['prompt']) {
  const fake = {
    initialize: mock(() => Promise.resolve(engine)),
    createSession: mock(() => Promise.resolve({ sessionId: 'session' })),
    prompt: mock(prompt),
    closeSession: mock(() => Promise.resolve({})),
    cancel: mock(),
    close: mock(),
  }

  return mock(() => Promise.resolve(fake as unknown as ToollessClient))
}

test('the turn usage update reaches the caller callback', async () => {
  const reports: unknown[] = []
  const connect = client((_id, _text, delta, onUpdate) => {
    delta('{"blocks":[]}')
    onUpdate?.({ kind: 'turn-usage', usage: { inputTokens: 7, outputTokens: 3 } })

    return Promise.resolve({ stopReason: 'end_turn' })
  })

  expect(await ownAiAnswer({ ...base, onUsage: (report) => reports.push(report) }, connect)).toBe(
    '{"blocks":[]}',
  )
  expect(reports).toEqual([{ usage: { inputTokens: 7, outputTokens: 3 } }])
})

test('a usage field on the prompt result is also reported, and absence reports nothing', async () => {
  const reports: unknown[] = []
  const connect = client(() =>
    Promise.resolve({ stopReason: 'end_turn', usage: { totalTokens: 12 } }),
  )

  await ownAiAnswer({ ...base, onUsage: (report) => reports.push(report) }, connect)
  expect(reports).toEqual([{ usage: { totalTokens: 12 }, stopReason: 'end_turn' }])

  const none: unknown[] = []
  const empty = client(() => Promise.resolve({ stopReason: 'end_turn' }))

  await ownAiAnswer({ ...base, onUsage: (report) => none.push(report) }, empty)
  expect(none).toEqual([])
})
