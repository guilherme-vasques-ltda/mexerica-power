import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock, spyOn, test } from 'bun:test'

import { toast } from '../../components/ui/toast'

import { compactCommand, compactConversation } from './compact'
import { wrapCompactSend } from './wrapSend'

const shown: [string, string][] = []
let spies: { mockRestore: () => void }[] = []

const scope = { teamId: 'team', sessionId: 'chat' }
let answer: () => Promise<unknown>
let calls: unknown[][] = []
const had = globalThis.window

beforeEach(() => {
  shown.length = 0
  spies = (['info', 'success', 'error'] as const).map((type) =>
    spyOn(toast, type).mockImplementation((title) => {
      shown.push([type, String(title)])

      return ''
    }),
  )
  calls = []
  answer = async () => ({ results: [{ sessionId: 'bot', title: 'Bot', result: 'compacted' }] })
  Object.assign(globalThis, {
    window: {
      api: {
        mexericaCompact: (...args: unknown[]) => {
          calls.push(args)

          return answer()
        },
      },
    },
  })
})
afterEach(() => {
  for (const spy of spies) spy.mockRestore()
  Object.assign(globalThis, { window: had })
})

const refused = (code: string) =>
  Promise.reject(new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'x', code })}`))

test('only a message that starts with the command is one', () => {
  assert.equal(compactCommand('/compact'), 'alone')
  assert.equal(compactCommand('  /COMPACT \n'), 'alone')
  assert.equal(compactCommand('/compact', 1), 'mixed')
  assert.equal(compactCommand('/compact keep the plan'), 'mixed')
  assert.equal(compactCommand('/compact[Image #1]', 1), 'mixed')
  assert.equal(compactCommand('[Image #1]/compact', 1), 'mixed')
  assert.equal(compactCommand('[Image #1] what does /compact do?', 1), null)
  for (const text of ['use /compact here', '> /compact', '/compacted', '"/compact"', 'compact'])
    assert.equal(compactCommand(text), null, text)
})

test('the command never reaches the chat; other messages do', async () => {
  const send = mock(() => true)
  const wrapped = wrapCompactSend(scope, send)

  assert.equal(await wrapped('/compact', []), true)
  assert.equal(await wrapped('/compact and more', []), false)
  assert.equal(await wrapped('/compact', ['a.png']), false)
  assert.equal(send.mock.calls.length, 0)
  assert.deepEqual(calls, [['chat', 'team']])
  assert.equal(await wrapped('tell me about /compact', []), true)
  assert.equal(send.mock.calls.length, 1)
})

test('success shows only once the server confirms it, and a repeat waits for the first', async () => {
  let done = (_: unknown) => {}

  answer = () =>
    new Promise((resolve) => {
      done = resolve
    })
  const first = compactConversation(scope)

  await compactConversation(scope)
  assert.equal(calls.length, 1)
  assert.ok(shown.every(([type]) => type === 'info'))
  done({ results: [{ sessionId: 'bot', result: 'compacted' }] })
  await first
  assert.equal(shown.at(-1)?.[0], 'success')
})

test('every other ending is told apart and is no success', async () => {
  for (const result of ['renewed', 'nothing', 'busy', 'offline', 'failed', 'unconfirmed']) {
    answer = async () => ({ results: [{ sessionId: 'bot', result }] })
    await compactConversation(scope)
    assert.notEqual(shown.at(-1)?.[0], 'success', result)
  }
  assert.equal(new Set(shown.slice(1).map(([, title]) => title)).size, 7)
})

test('a group names each Bot', async () => {
  answer = async () => ({
    results: [
      { sessionId: 'a', title: 'Ana', result: 'compacted' },
      { sessionId: 'b', title: 'Rui', result: 'offline' },
    ],
  })
  await compactConversation(scope)
  assert.match(shown.at(-2)?.[1] ?? '', /^Ana: /)
  assert.match(shown.at(-1)?.[1] ?? '', /^Rui: /)
})

test('an older server, a chat without AI, a guest and a new chat each say why', async () => {
  answer = () => refused('route_not_found')
  await compactConversation(scope)
  assert.match(shown.at(-1)?.[1] ?? '', /Update the server/)
  answer = () => refused('compaction_no_session')
  await compactConversation(scope)
  assert.match(shown.at(-1)?.[1] ?? '', /No AI answers/)
  calls = []
  await compactConversation({ teamId: 'team' })
  assert.match(shown.at(-1)?.[1] ?? '', /Only the owner/)
  await compactConversation({ teamId: 'team', newChat: true })
  assert.match(shown.at(-1)?.[1] ?? '', /nothing to compact/)
  assert.equal(calls.length, 0)
})
