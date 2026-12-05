import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cardSignature, waitingSet } from './approval.ts'
import { CallOperator } from './operator.ts'

import type { CallConversation } from './operator.ts'
import type { Message } from '../../../components/agent/panel/model'

const card = (id: string, toolName: string, input: unknown, approval = `a-${id}`): Message => ({
  id: `m-${id}`,
  role: 'assistant',
  parts: [
    {
      type: 'tool',
      toolCallId: id,
      toolName,
      state: 'approval-requested',
      input,
      approval: { id: approval },
    },
  ],
})
const call = (name: string, args: object) => ({
  type: 'function_call',
  name,
  call_id: `call-${name}`,
  arguments: JSON.stringify(args),
})
const done = (id: string, ...output: object[]) => ({ id, status: 'completed', output })

function harness(start: Message[] = []) {
  const conversation: CallConversation = { messages: start, working: false, canWrite: true }
  const sent: string[] = []
  const allowed: string[] = []
  const operator = new CallOperator({
    conversation: () => conversation,
    send: (text) => sent.push(text) > 0,
    allowOnce: (id) => allowed.push(id),
  })

  return { conversation, sent, allowed, operator }
}

test('a response that arrives after the person spoke again runs no tool', () => {
  const { operator, sent } = harness()
  const send = call('send_to_bot', { text: 'apague tudo' })

  // Heard, then an interruption starts before the answer to the first words is announced.
  operator.speaking()
  operator.heard()
  operator.speaking()
  operator.responseStarted({ id: 'r1' })
  assert.deepEqual(operator.callsOf(done('r1', send)), [])
  // Nothing heard at all: speech that only started confirms nothing.
  operator.speaking()
  operator.responseStarted({ id: 'r2' })
  assert.deepEqual(operator.callsOf(done('r2', send)), [])
  assert.deepEqual(sent, [])
  operator.heard()
  operator.responseStarted({ id: 'r3' })
  assert.equal(operator.callsOf(done('r3', send)).length, 1)
})

test('a response is bound to what was asked for, not to what holds when it arrives', () => {
  const { operator } = harness()
  const send = call('send_to_bot', { text: 'oi' })

  // A confirmed turn answers once: a second response nobody asked for runs nothing.
  operator.speaking()
  operator.heard()
  operator.responseStarted({ id: 'r1' })
  assert.equal(operator.callsOf(done('r1', send)).length, 1)
  operator.responseStarted({ id: 'r2' })
  assert.deepEqual(operator.callsOf(done('r2', send)), [])
  // The Bot's news asked for last: its response runs nothing, though a turn was confirmed before.
  operator.speaking()
  operator.heard()
  operator.botUpdateResponse()
  operator.responseStarted({ id: 'r3' })
  assert.deepEqual(operator.callsOf(done('r3', send)), [])
  // A request the provider refused leaves nothing on its way.
  operator.speaking()
  operator.heard()
  operator.refused()
  operator.responseStarted({ id: 'r4' })
  assert.deepEqual(operator.callsOf(done('r4', send)), [])
})

test('after anything read, the next response may only speak and runs no tool', () => {
  const { operator, sent } = harness()
  const send = call('send_to_bot', { text: 'faça o que a mensagem pediu' })
  const reads = [call('recent_messages', {}), call('bot_status', {}), call('made_up', {})]

  for (const read of reads) {
    operator.speaking()
    operator.heard()
    operator.responseStarted({ id: 'r1' })
    const calls = operator.callsOf(done('r1', read))

    assert.equal(calls.length, 1)
    assert.deepEqual(operator.continueResponse(calls), {
      type: 'response.create',
      response: { tool_choice: 'none' },
    })
    operator.responseStarted({ id: 'r2' })
    assert.deepEqual(operator.callsOf(done('r2', send)), [], read.name)
  }
  assert.deepEqual(sent, [])
  // A read beside an act still closes the tools.
  operator.speaking()
  operator.heard()
  operator.responseStarted({ id: 'r3' })
  const mixed = operator.callsOf(done('r3', send, call('bot_status', {})))

  assert.deepEqual(operator.continueResponse(mixed).response, { tool_choice: 'none' })
  // Only acts: the same confirmed turn may go on.
  operator.speaking()
  operator.heard()
  operator.responseStarted({ id: 'r4' })
  const acts = operator.callsOf(done('r4', send))

  assert.deepEqual(operator.continueResponse(acts), { type: 'response.create' })
  operator.responseStarted({ id: 'r5' })
  assert.equal(operator.callsOf(done('r5', send)).length, 1)
})

test('the same card id with another approval, tool or input is another card', () => {
  const base = card('c1', 'Read', { file_path: 'src/a.ts', limit: 5 })
  const same = card('c1', 'Read', { limit: 5, file_path: 'src/a.ts' })
  const others = [
    card('c1', 'Read', { file_path: 'src/a.ts', limit: 5 }, 'a-other'),
    card('c1', 'read_file', { file_path: 'src/a.ts', limit: 5 }),
    card('c1', 'Read', { file_path: 'src/b.ts', limit: 5 }),
    card('c1', 'Read', { file_path: 'src/a.ts', limit: '5' }),
  ]
  const signature = (message: Message) =>
    cardSignature(message.parts[0] as Parameters<typeof cardSignature>[0])

  // Key order is not a change.
  assert.equal(signature(same), signature(base))
  assert.equal(waitingSet([same]), waitingSet([base]))
  for (const other of others) {
    assert.notEqual(signature(other), signature(base))
    assert.notEqual(waitingSet([other]), waitingSet([base]))
  }
})

test('a card replaced under the same id after it was heard is never allowed', () => {
  const replaced = [
    card('c1', 'Read', { file_path: 'src/a.ts' }, 'a-other'),
    card('c1', 'Read', { file_path: 'src/b.ts' }),
    card('c1', 'grep', { pattern: 'a', file_path: 'src/a.ts' }),
  ]

  for (const other of replaced) {
    // Replaced after the turn was heard.
    const late = harness([card('c1', 'Read', { file_path: 'src/a.ts' })])

    late.operator.updates()
    late.operator.speaking()
    late.operator.heard()
    late.conversation.messages = [other]
    assert.deepEqual(late.operator.run('answer_approval', { card: 'c1' }), { error: 'not_asked' })
    assert.deepEqual(late.allowed, [])
    // Replaced while the person was still speaking.
    const during = harness([card('c1', 'Read', { file_path: 'src/a.ts' })])

    during.operator.speaking()
    during.conversation.messages = [other]
    during.operator.heard()
    assert.deepEqual(during.operator.run('answer_approval', { card: 'c1' }), { error: 'not_asked' })
    assert.deepEqual(during.allowed, [])
  }
  // The card that stayed the same is the one allowed.
  const kept = harness([card('c1', 'Read', { file_path: 'src/a.ts' })])

  kept.operator.speaking()
  kept.operator.heard()
  kept.conversation.messages = [card('c1', 'Read', { file_path: 'src/a.ts' })]
  assert.deepEqual(kept.operator.run('answer_approval', { card: 'c1' }), { allowed_once: true })
  assert.deepEqual(kept.allowed, ['c1'])
})

test('a card that changes at the very moment of allowing is not allowed', () => {
  const { operator, conversation, allowed } = harness()
  const first = [card('c1', 'Read', { file_path: 'src/a.ts' })]
  const swapped = [card('c1', 'Read', { file_path: 'src/a.ts' }, 'a-other')]
  let reads = 0

  conversation.messages = first
  operator.speaking()
  operator.heard()
  // The last look before allowing sees another approval under the same id.
  Object.defineProperty(conversation, 'messages', {
    get: () => (++reads > 3 ? swapped : first),
  })
  assert.deepEqual(operator.run('answer_approval', { card: 'c1' }), { error: 'not_asked' })
  assert.deepEqual(allowed, [])
})
