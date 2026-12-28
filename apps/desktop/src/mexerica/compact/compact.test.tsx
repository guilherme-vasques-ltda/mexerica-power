import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock, spyOn, test } from 'bun:test'

import { toast } from '../../components/ui/toast'

import { compactCommand, compactConversation } from './compact'
import { pendingRenewal } from './renewal'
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

const asks = (renewal = 'signed') => ({
  results: [{ sessionId: 'bot', title: 'Bot', result: 'confirm', renewal }],
})
const question = async () => {
  for (let i = 0; i < 20 && !pendingRenewal('chat'); i += 1) await Promise.resolve()

  return pendingRenewal('chat')
}

test('a new session waits for a yes, and a no leaves everything as it was', async () => {
  answer = async () => asks()
  const refusedRun = compactConversation(scope)

  ;(await question())?.answer(false)
  await refusedRun
  assert.deepEqual(calls, [['chat', 'team']])
  assert.match(shown.at(-1)?.[1] ?? '', /Nothing changed/)

  calls = []
  const agreed = compactConversation(scope)
  const asked = await question()

  answer = async () => ({ results: [{ sessionId: 'bot', result: 'renewed' }] })
  asked?.answer(true)
  await agreed
  assert.deepEqual(calls, [
    ['chat', 'team'],
    ['chat', 'team', ['signed']],
  ])
  assert.match(shown.at(-1)?.[1] ?? '', /started a new session/)
  assert.equal(pendingRenewal('chat'), undefined)
})

test('an answer the server no longer takes is asked again, never assumed', async () => {
  answer = async () => asks('old')
  const run = compactConversation(scope)
  const first = await question()

  answer = async () => asks('new')
  first?.answer(true)
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(calls.length, 2)
  pendingRenewal('chat')?.answer(false)
  await run
  assert.equal(calls.length, 2)
})

test('in a group only the Bots that need it are asked about', async () => {
  answer = async () => ({
    results: [
      { sessionId: 'a', title: 'Ana', result: 'compacted' },
      { sessionId: 'b', title: 'Rui', result: 'confirm', renewal: 'signed-b' },
    ],
  })
  const run = compactConversation(scope)
  const asked = await question()

  assert.deepEqual(asked?.names, ['Rui'])
  answer = async () => ({ results: [{ sessionId: 'b', title: 'Rui', result: 'renewed' }] })
  asked?.answer(true)
  await run
  assert.deepEqual(calls.at(-1), ['chat', 'team', ['signed-b']])
  assert.match(shown.at(-1)?.[1] ?? '', /^Rui: /)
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
