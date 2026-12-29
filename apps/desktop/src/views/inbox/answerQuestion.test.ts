import assert from 'node:assert/strict'
import test from 'node:test'

import { inboxCount } from './inboxItems.ts'

import type { AgentConversation } from '../../api/agent-types.ts'

type Listener = (payload: { streamId: string; event: unknown }) => void
const listeners = new Set<Listener>()
const started: {
  streamId: string
  sessionId: string
  decisionReplyTo?: string
  messages: unknown[]
}[] = []
const answers: unknown[][] = []
const dismissals: unknown[][] = []
let answerFails = false
let answerError = 'This question is no longer open'

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    api: {
      onAgentEvent: (listener: Listener) => {
        listeners.add(listener)

        return () => listeners.delete(listener)
      },
      agentStart: async (args: (typeof started)[number]) => {
        started.push(args)
      },
      agentResolveDecision: async (...args: unknown[]) => {
        dismissals.push(args)

        return { ok: true, resolved: true }
      },
      agentAnswerDecision: async (...args: unknown[]) => {
        answers.push(args)
        if (answerFails) throw new Error(answerError)

        return { ok: true }
      },
    },
  },
})

const inbox = await import('./useInbox.ts')
// The listing the badge last read, and the count it shows with this device's answers.
let listing: AgentConversation[] = []
const publish = (conversations: AgentConversation[]) => {
  listing = conversations
  inbox.settleAnswers(conversations)
}
const count = () => inboxCount(listing, inbox.answeredOnDevice())
const settle = () => new Promise((resolve) => setImmediate(resolve))
const emit = (streamId: string, event: unknown) => {
  for (const listener of [...listeners]) listener({ streamId, event })
}
const waiting = (id: string) =>
  ({
    sessionId: 'agent',
    isOwner: true,
    inputRequests: [{ id, category: 'preference', question: '?', askedAt: '', status: 'open' }],
  }) as AgentConversation

test('a choice is sent as the viewer message and its card leaves at once', async () => {
  publish([waiting('q-ok')])
  void inbox.answerQuestion('team', 'agent', 'q-ok', 'Ship it')

  assert.equal(count(), 0, 'gone before the turn starts')
  assert.deepEqual(started.at(-1)?.messages, [
    {
      id: (started.at(-1)?.messages[0] as { id: string }).id,
      role: 'user',
      parts: [{ type: 'text', text: 'Ship it' }],
    },
  ])
  assert.equal(started.at(-1)?.decisionReplyTo, 'q-ok')
  emit(started.at(-1)!.streamId, { type: 'sse', data: { type: 'phase', phase: 'saving-turn' } })
  await settle()
  assert.equal(count(), 0, 'and stays gone once it started')
})

test('a send that fails brings the card back, with why', async () => {
  publish([waiting('q-fail')])
  void inbox.answerQuestion('team', 'agent', 'q-fail', 'Ship it')
  assert.equal(count(), 0)
  emit(started.at(-1)!.streamId, { type: 'error', error: 'This question was already answered' })
  await settle()
  assert.equal(count(), 1)
  // The failure clears once the question is answered again.
  void inbox.answerQuestion('team', 'agent', 'q-fail', 'Wait')
  assert.equal(count(), 0)
})

test('only a line the server took counts as sent; anything else brings the card back, saying why', async () => {
  const opening = [
    { type: 'sse', data: { type: 'atlas-turn-start', messages: [] } },
    { type: 'sse', data: { type: 'phase', phase: 'request-accepted' } },
  ]
  const http = (code: string, status: string, message: string) => ({
    type: 'error',
    error: `Agent chat request failed with ${code} (HTTP ${status}).\n${message}\nrequestId=r1\ncontext=streamId=s`,
  })
  const UNSURE = 'Could not confirm what happened to this message.'
  const cases: [string, object[], string | undefined][] = [
    [
      'taken',
      [...opening, { type: 'sse', data: { type: 'phase', phase: 'saving-turn' } }],
      undefined,
    ],
    ['queued', [{ type: 'queued' }], undefined],
    ['tried again', [{ type: 'reset-partial' }, { type: 'queued' }], undefined],
    [
      'forbidden',
      [http('forbidden', '403 Forbidden', 'You can only view this conversation')],
      'You do not have access to this.',
    ],
    [
      'gone',
      [http('not_found', '404 Not Found', 'Conversation not found')],
      'Conversation not found',
    ],
    ['no words', [http('odd', '400 Bad Request', '')], 'Something went wrong. Try again.'],
    [
      'signed out there',
      [{ type: 'agent-setup-required', message: 'Claude Code is not set up yet.' }],
      'Sign in again on its computer, or switch this Agent to another AI.',
    ],
    ['not ready', [{ type: 'runtime-not-ready' }], "The AI isn't ready yet"],
    [
      'computer off',
      [{ type: 'computer-wait-offer' }],
      'The computer is offline. Open it and try again.',
    ],
    [
      'not stored',
      [...opening, { type: 'topic-send-refused', message: 'This model is not available' }],
      'This model is not available',
    ],
    ['no answer', [{ type: 'chat-unconfirmed' }], UNSURE],
    ['broke off', [...opening, { type: 'error', error: 'lost' }], UNSURE],
    ['nothing said', [{ type: 'end' }], UNSURE],
    ['account changed', [{ type: 'aborted' }], 'You were signed out. Sign in again.'],
  ]

  const others = listeners.size

  for (const [name, events, why] of cases) {
    publish([waiting(name)])
    const answered = inbox.answerQuestion('team', 'agent', name, 'Saved to /run/x')

    for (const event of [...events, { type: 'end' }]) emit(started.at(-1)!.streamId, event)
    assert.equal(await answered, why, name)
    assert.equal(count(), why ? 1 : 0, name)
    assert.equal(inbox.answerFailure(name), why, name)
    assert.equal(listeners.size, others, `${name}: no listener left`)
  }
})

test('an answer goes to the server, which wakes the agent; the card leaves at once', async () => {
  publish([waiting('q-answer')])
  const messagesBefore = started.length
  const sent = inbox.answerDecision('team', 'agent', 'q-answer', { choices: ['Ship it'] })

  assert.equal(count(), 0, 'gone at once')
  await sent
  assert.deepEqual(answers.at(-1), ['agent', 'q-answer', 'team', { choices: ['Ship it'] }])
  assert.equal(started.length, messagesBefore, 'no message is sent')
  assert.equal(count(), 0, 'and stays gone once answered')
})

test('an answer the server refuses brings the card back', async () => {
  publish([waiting('q-refused')])
  answerFails = true
  await inbox.answerDecision('team', 'agent', 'q-refused', { text: 'Ship it' })
  answerFails = false
  assert.equal(count(), 1)
})

test('an Inbox answer leaves at once and is sent at once, saying it was given in the Inbox', () => {
  answerFails = false
  publish([waiting('h1'), waiting('h2')])
  const before = answers.length

  inbox.replyInInbox('team', 'agent', 'h1', { choices: ['Yes'] }, () => {})
  assert.equal(count(), 1)
  assert.deepEqual(answers.slice(before), [
    ['agent', 'h1', 'team', { choices: ['Yes'], answeredIn: 'inbox' }],
  ])
})

test('an Inbox answer refused says why, though its question is already gone', async () => {
  answerFails = true
  publish([waiting('h3')])
  const reasons: (string | undefined)[] = []

  inbox.replyInInbox('team', 'agent', 'h3', { choices: ['Yes'] }, (reason) => reasons.push(reason))
  await settle()
  await settle()
  assert.deepEqual(reasons, ['This question is no longer open'])
  answerFails = false
})

test("a refused answer says the server's message, not the IPC error around it", async () => {
  answerFails = true
  answerError =
    "Error invoking remote method 'agent:answerDecision': Error: __ATLAS_API_ERROR__" +
    '{"message":"Answer this question in its own card","code":"decision_not_answerable"}'
  publish([waiting('h4')])
  const reasons: (string | undefined)[] = []

  inbox.replyInInbox('team', 'agent', 'h4', { text: 'Done' }, (reason) => reasons.push(reason))
  await settle()
  await settle()
  assert.deepEqual(reasons, ['Answer this question in its own card'])
  answerFails = false
  answerError = 'This question is no longer open'
})

test('an Inbox dismissal leaves at once and is sent at once with its reason', () => {
  publish([waiting('d1')])
  inbox.replyInInbox('team', 'agent', 'd1', { dismissed: true, reason: 'Not now' }, () => {})
  assert.equal(count(), 0)
  assert.deepEqual(dismissals, [['agent', 'd1', 'team', 'dismissed', 'Not now']])
})

test("a conversation's card answers with the revision it showed, and none to a server without it", async () => {
  const card = { toolCallId: 'r1', question: 'Send it?' }
  const listed = { id: 'r1', question: 'Send it?' }

  publish([waiting('r1')])
  await inbox.cardAnswers('team', 'agent', [{ ...listed, revision: 2 }])({ text: 'Yes' }, card)
  assert.deepEqual(answers.at(-1), ['agent', 'r1', 'team', { text: 'Yes', revision: 2 }])
  await inbox.cardAnswers('team', 'agent', [{ ...listed, revision: 0 }])({ text: 'Yes' }, card)
  assert.deepEqual(answers.at(-1), ['agent', 'r1', 'team', { text: 'Yes', revision: 0 }])
  await inbox.cardAnswers('team', 'agent', [listed])({ text: 'Yes' }, card)
  assert.deepEqual(answers.at(-1), ['agent', 'r1', 'team', { text: 'Yes' }])
})
