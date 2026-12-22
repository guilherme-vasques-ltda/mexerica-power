import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { Message } from './model.ts'

mock.module('./taskTranscript.ts', { namedExports: { CONVERSATION_TAIL_LIMIT: 2 } })
mock.module('./persistence.ts', {
  namedExports: { fromPersistedMessages: (messages: unknown[]) => messages },
})
const { readStoredReply } = await import('./storedReply.ts')

const messages = (...ids: string[]) =>
  ids.map((id) => ({ id, role: 'assistant', parts: [] })) as unknown as Message[]

function read(rewound: boolean) {
  const current = { streaming: false, messages: messages('a', 'b', 'c', 'd'), error: null }
  const asked: number[] = []
  const result = readStoredReply({
    current,
    readTab: () => current,
    load: async (tail) => {
      asked.push(tail)

      return { messages: messages('b', 'x') as never, messagesFirstIndex: 1 }
    },
    messageCount: 4,
    contentChanged: false,
    manual: false,
    ...(rewound && { rewinds: [{ id: 'r1', messageId: 'b', at: '', hidden: 1 }] }),
  })

  return { asked, result }
}

test('a rewound conversation is read again even when its length is the same', async () => {
  const same = read(false)

  assert.equal(await same.result, null)
  assert.deepEqual(same.asked, [])

  const { asked, result } = read(true)
  const stored = await result

  assert.deepEqual(asked, [2])
  assert.ok(stored?.kind === 'stored')
  assert.deepEqual(
    stored.transcript.messages.map(({ id }) => id),
    ['b', 'x'],
  )
  assert.equal(stored.transcript.historyBaseIndex, 1)
  assert.equal(stored.transcript.rewinds?.[0]?.id, 'r1')
})
