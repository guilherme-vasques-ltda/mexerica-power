// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { beforeEach, mock, spyOn, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { AgentConversation, AgentInputRequest } from '../../api/agent-types'
import type { ReactNode } from 'react'

mock.module('../../hooks/useTeamRole', () => ({ useTeamRole: () => 'ADMINISTRATOR' }))
mock.module('../../components/agent/MessageResponse', () => ({
  MessageResponse: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))
mock.module('../../components/channels/ChannelFiles', () => ({ PushedFiles: () => null }))

const dom = new Window()
const sent: DecisionAnswer[] = []
const decided: unknown[][] = []
let refusal: string | undefined
let started = 0
const answered = async (answer: DecisionAnswer) => {
  sent.push(answer)
  if (refusal) throw new Error(refusal)

  return { ok: true }
}

// The server, as the window's bridge to it answers.
Object.assign(dom, {
  api: {
    agentAnswerDecision: (_s: string, _r: string, _t: string, answer: DecisionAnswer) =>
      answered(answer),
    mexericaAnswerTopicDecision: (
      _t: string,
      _s: string,
      _r: string,
      _b: string,
      answer: DecisionAnswer,
    ) => answered(answer),
    agentResolveDecision: async () => ({ ok: true, resolved: true }),
    agentExplainToolApproval: async () => ({ text: 'This explains the action.', more: false }),
    agentDecideToolApproval: async (...args: unknown[]) => {
      decided.push(args)
      throw new Error('fetch failed')
    },
    agentSaveSecret: async () => ({ path: '/run/secrets/API_KEY' }),
    onAgentEvent: () => () => {},
    agentStart: () => {
      started += 1

      return Promise.reject(new Error('fetch failed'))
    },
  },
})
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  HTMLTextAreaElement: dom.HTMLTextAreaElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../lib/query/client')
const { setStorageAccount } = await import('../../app/accountStorage')
const { ChoiceCard } = await import('../../components/agent/panel/ChoiceCard')
const { ConnectCardContext } = await import('../../components/agent/panel/connectCardContext')
const { matchInputRequest, requestQuestion } =
  await import('../../components/agent/panel/replyTarget')
const { BotChatQuestion } = await import('../../components/channels/BotChatQuestions')
const { TopicDecision } = await import('../../mexerica/bot-topics/TopicDecisionCard')
const { atRevision } = await import('../../mexerica/decision-revision')
const { readsApprovalDetails } = await import('../../mexerica/inbox-approval/useApprovalScroll')
const { DecisionCard } = await import('./DecisionCard')
const { dismissQuestion } = await import('./dismissQuestion')
const { ToolApprovalCard } = await import('./ToolApprovalCard')
const inbox = await import('./useInbox')
const { unsentPlace } = await import('./unsentAnswers')

const CHANGED =
  "Error invoking remote method 'x': Error: __ATLAS_API_ERROR__" +
  '{"message":"This question changed. Read it again and answer.","code":"decision_changed"}'
const form = (id: string, extra: Partial<AgentInputRequest> = {}): AgentInputRequest => ({
  id,
  category: 'preference',
  question: 'The guide',
  questions: [
    { question: 'Which cover?', options: ['Square', 'Stalls'], multiSelect: false },
    { question: 'Which title?', options: ['Fair', 'Market'], multiSelect: false },
  ],
  askedAt: '2026-12-20T12:00:00Z',
  status: 'open',
  revision: 1,
  ...extra,
})

type At = { team: string; session: string }
type Surface = (request: AgentInputRequest, at: At) => ReactNode

// Every card a question is answered in, each through the app's own calls.
const inChat: Surface = (request, { team, session }) => {
  const questions = [requestQuestion(request)]

  return createElement(
    ConnectCardContext.Provider,
    {
      value: {
        send: () => true,
        answer: inbox.cardAnswers(team, session, questions),
        unsent: (card) => unsentPlace(team, session, matchInputRequest(card, questions)),
        openQuestions: questions,
      },
    },
    createElement(ChoiceCard, {
      ...requestQuestion(request),
      toolCallId: request.id,
      category: request.category,
      options: request.options ?? [],
      state: 'open',
    } as Parameters<typeof ChoiceCard>[0]),
  )
}
const inBotChat: Surface = (request, { team, session }) =>
  createElement(BotChatQuestion, {
    request: { sessionId: session, title: 'Task', inputRequest: request },
    teamId: team,
    dismissible: true,
    onAnswer: (answer: DecisionAnswer, id: string) =>
      void inbox.answerDecision(team, session, id, atRevision(answer, request)),
  })
const inInbox: Surface = (request, { team, session }) =>
  createElement(DecisionCard, {
    teamId: team,
    conversation: { sessionId: session, title: 'Task', canManage: true } as AgentConversation,
    bot: undefined,
    request,
    keys: true,
    onAnswer: (answer) =>
      inbox.replyInInbox(team, session, request.id, atRevision(answer, request), () => {}),
    onSnooze: () => {},
    onDismiss: () => {},
    onOpenSource: () => {},
  })
const inTopic: Surface = (request, { team, session }) =>
  createElement(TopicDecision, {
    teamId: team,
    bot: 'bot',
    topicSessionId: session,
    name: 'Topic',
    decision: request as Parameters<typeof TopicDecision>[0]['decision'],
  })
const surfaces = { inChat, inBotChat, inInbox, inTopic }
const HERE = { team: 'team', session: 's' }

const box = dom.document.createElement('div')
const root = createRoot(box as unknown as HTMLElement)
const composer = dom.document.createElement('textarea')

dom.document.body.append(box, composer)

// The card is out of the list while its answer is on its way, as the lists leave it out.
function Listed({
  surface,
  request,
  at,
}: {
  surface: Surface
  request: AgentInputRequest
  at: At
}) {
  const away = inbox.useAnsweredOnDevice()
  const hidden =
    surface !== inChat &&
    (away.has(request.id) || away.has(`mexerica-topic:${at.session}:${request.id}`))

  return hidden ? null : surface(request, at)
}
const draw = (node: ReactNode) => act(async () => root.render(node))
const show = (surface: Surface, request: AgentInputRequest, at = HERE) =>
  draw(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(Listed, { surface, request, at }),
    ),
  )
const reopen = async (surface: Surface, request: AgentInputRequest, at = HERE) => {
  await draw(null)
  await show(surface, request, at)
}
const buttons = () => [...box.querySelectorAll('button')]
const tap = (label: string) =>
  act(async () =>
    buttons()
      // The source button ends with a weekday too, such as Sunday.
      .find((b) => !b.closest('header') && b.textContent?.endsWith(label))
      ?.click(),
  )
const type = (words: string) =>
  act(async () => {
    const field = box.querySelector('input')!

    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
      field,
      words,
    )
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
const press = (key: string) =>
  act(async () => dom.dispatchEvent(new dom.KeyboardEvent('keydown', { key, bubbles: true })))
/** What the form shows: its picked options, its words and whether it can be sent. */
const shown = () => ({
  picked: buttons()
    .filter((b) => b.getAttribute('aria-checked') === 'true')
    .map((b) => b.textContent),
  words: box.querySelector('input')?.value ?? null,
  send: buttons().some((b) => b.textContent === 'Send' && !b.disabled),
})
const BLANK = { picked: [], words: null, send: false }
const FILLED = { picked: ['Stalls'], words: 'Pomar in spring', send: true }

async function fill() {
  await tap('Stalls')
  await act(async () =>
    buttons()
      .filter((b) => b.textContent === 'Other…')[1]
      ?.click(),
  )
  await type('Pomar in spring')
  assert.deepEqual(shown(), FILLED)
}

async function failToSend(surface: Surface, request: AgentInputRequest, why = 'fetch failed') {
  const before = sent.length

  await reopen(surface, request)
  await fill()
  refusal = why
  await tap('Send')
  assert.equal(sent.length, before + 1)
}

/** What is written into any `Map` while `run` goes on: where a kept answer would have to be. */
async function remembered(run: () => Promise<void>) {
  const set = spyOn(Map.prototype, 'set')

  try {
    await run()

    return set.mock.calls
      .map(([, value]) => value as unknown)
      .filter(
        (value) => value && typeof value === 'object' && 'states' in value && 'failed' in value,
      )
  } finally {
    set.mockRestore()
  }
}

beforeEach(async () => {
  sent.length = 0
  started = 0
  refusal = undefined
  setStorageAccount('ana@server')
  await draw(null)
})

for (const [name, surface] of Object.entries(surfaces)) {
  test(`${name}: an answer that could not be sent is back on its card, to send again`, async () => {
    const request = form(`fails-${name}`)

    await show(surface, request)
    await fill()
    composer.focus()
    refusal = 'fetch failed'
    await tap('Send')
    assert.equal(sent.length, 1)
    assert.deepEqual(shown(), FILLED)
    // The person may be typing elsewhere by then.
    assert.equal(dom.document.activeElement, composer)
    await reopen(surface, request)
    assert.deepEqual(shown(), FILLED)
    assert.equal(sent.length, 1, 'never sent again by itself')

    refusal = undefined
    await tap('Send')
    assert.equal(sent.length, 2)
    assert.deepEqual(sent[1], sent[0])
    await act(async () => inbox.settleAnswers([]))
    await reopen(surface, request)
    assert.deepEqual(shown(), BLANK, 'let go once it was sent')
  })

  test(`${name}: a question the Bot changed comes back empty`, async () => {
    const id = `changed-${name}`

    await failToSend(surface, form(id), CHANGED)
    assert.deepEqual(shown(), BLANK)

    // Changed after the answer failed for another reason: opened again, or open meanwhile.
    await failToSend(surface, form(id))
    await reopen(surface, form(id, { revision: 2 }))
    assert.deepEqual(shown(), BLANK)
    await reopen(surface, form(id))
    assert.deepEqual(shown(), FILLED)
    await show(surface, form(id, { revision: 2 }))
    assert.deepEqual(shown(), BLANK)
  })

  test(`${name}: an answer shows for no other account, team, conversation or question`, async () => {
    const request = form(`scope-${name}`)

    await failToSend(surface, request)
    for (const at of [
      { ...HERE, team: 'other' },
      { ...HERE, session: 'other' },
    ]) {
      await reopen(surface, request, at)
      assert.deepEqual(shown(), BLANK)
    }
    await reopen(surface, form(`scope-${name}-other`))
    assert.deepEqual(shown(), BLANK)
    setStorageAccount('bia@server')
    await reopen(surface, request)
    assert.deepEqual(shown(), BLANK)
    setStorageAccount('ana@server')
    await reopen(surface, request)
    assert.deepEqual(shown(), FILLED)
  })

  for (const [kind, extra] of Object.entries({
    approval: { category: 'approval' },
    risk: { category: 'risk_tradeoff' },
    plan: {
      planId: 'p',
      questions: undefined,
      options: ['Stalls', 'Market'],
      multiSelect: true,
    },
  }))
    test(`${name}: ${kind} comes back empty, and nothing of it is kept`, async () => {
      const request = form(`${kind}-${name}`, extra)

      assert.equal(unsentPlace('team', 's', requestQuestion(request)), undefined)
      const kept = await remembered(async () => {
        await reopen(surface, request)
        await tap('Stalls')
        await tap('Market')
        refusal = 'fetch failed'
        await tap('Send')
      })

      assert.equal(sent.length, 1)
      assert.deepEqual(kept, [])
      assert.deepEqual(shown(), BLANK)
    })
}

test('words for a one-tap question come back in their open field, without the caret or its keys', async () => {
  const request = form('one-tap', { questions: undefined, options: ['Saturday', 'Sunday'] })

  await show(inInbox, request)
  await tap('Other…')
  await type('Both days')
  composer.focus()
  refusal = 'fetch failed'
  await tap('Send')
  assert.equal(box.querySelector('input')?.value, 'Both days')
  assert.equal(dom.document.activeElement, composer)
  composer.blur()
  await press('2')
  assert.equal(sent.length, 1, 'a digit never answers while the words are open')

  // A tap answers instead of the words, and leaves nothing to put back.
  await tap('Sunday')
  assert.deepEqual(sent[1]?.choices, ['Sunday'])
  assert.equal(box.querySelector('input'), null)
  await press('2')
  assert.equal(sent.length, 3, 'and the keys choose again')
})

test('an answer is let go once its question is dismissed', async () => {
  for (const [id, dismiss] of [
    ['gone-inbox', () => inbox.dismissDecision('team', 's', 'gone-inbox')],
    ['gone-chat', () => dismissQuestion('team', 's', 'gone-chat')],
  ] as const) {
    const kept = await remembered(() => failToSend(inInbox, form(id)))

    assert.equal(kept.length, 1, 'an ordinary answer is the one thing kept')
    assert.deepEqual(shown(), FILLED)
    await act(async () => {
      await dismiss()
    })
    await act(async () => inbox.settleAnswers([]))
    await reopen(inInbox, form(id))
    assert.deepEqual(shown(), BLANK)
  }
})

test('a tool approval that could not be sent keeps nothing', async () => {
  const card = createElement(ToolApprovalCard, {
    teamId: 'team',
    row: {
      conversation: { sessionId: 's', title: 'Task' } as AgentConversation,
      bot: undefined,
      request: form('tool-approval:w', {
        category: 'tool-approval',
        questions: undefined,
        toolCallId: 'call',
        approvalTitle: 'Clear the build cache',
      }),
    },
    onOpenSource: () => {},
  })
  const kept = await remembered(async () => {
    await draw(card)
    await tap('Approve once')
  })

  assert.deepEqual(decided, [['s', 'call', 'team', 'allow', undefined]])
  assert.deepEqual(kept, [])
  await draw(null)
  await draw(card)
  assert.equal(decided.length, 1, 'nothing is sent again by itself')
  assert.ok(buttons().some((b) => b.textContent === 'Approve once' && !b.disabled))
})

test('explaining an action keeps its risk and choices, and a second click cannot answer the next card', async () => {
  const approval = (id: string) =>
    createElement(ToolApprovalCard, {
      key: id,
      teamId: 'team',
      row: {
        conversation: { sessionId: 's', title: 'Task' } as AgentConversation,
        bot: undefined,
        request: form(`tool-approval:${id}`, {
          category: 'tool-approval',
          questions: undefined,
          toolCallId: id,
          approvalTitle: 'Clear the build cache',
          body: 'The Agent describes the operation. '.repeat(150),
          input: { command: "printf 'cache file\\n'\n".repeat(25), description: 'Local fixture' },
          approvalWaitId: id,
          approvalExplainable: true,
          risk: { reasons: ['hidden_instruction'] },
        }),
      },
      onOpenSource: () => {},
    })
  const count = decided.length

  await draw(approval('first'))
  await tap("I don't understand")
  assert.match(box.textContent!, /This explains the action/)
  assert.ok(box.querySelector('[data-tool-risk]'))
  const command = box.querySelector('[data-approval-details] [role="group"][tabindex="0"]')

  assert.ok(command)
  assert.equal(command.closest('[data-approval-scroll]'), null)
  assert.ok(readsApprovalDetails(command as unknown as Element))
  const text = [...box.querySelectorAll('p')].find((node) =>
    node.textContent?.startsWith('The Agent describes the operation.'),
  )

  assert.ok(text)
  assert.ok(command.compareDocumentPosition(text) & dom.Node.DOCUMENT_POSITION_FOLLOWING)
  assert.notEqual(
    command.closest('[data-approval-details]'),
    text.closest('[data-approval-details]'),
  )
  await tap('Approve once')
  assert.match(box.querySelector('[role="alert"]')!.textContent!, /Could not send/)
  assert.equal(decided.length, count + 1)

  await draw(approval('second'))
  assert.doesNotMatch(box.textContent!, /This explains the action/)
  const approve = buttons().find((button) => button.textContent === 'Approve once')!

  await act(async () => {
    approve.dispatchEvent(new dom.MouseEvent('click', { bubbles: true, detail: 2 }))
  })
  assert.equal(decided.length, count + 1)
  assert.ok(!approve.disabled)
})

test('a secret is never kept, and its card comes back empty', async () => {
  const request = form('secret', {
    category: 'credential',
    question: 'The key',
    questions: undefined,
    secretName: 'API_KEY',
  })

  assert.equal(unsentPlace('team', 's', requestQuestion(request)), undefined)
  for (const surface of [inBotChat, inInbox]) {
    const before = started
    const kept = await remembered(async () => {
      await reopen(surface, request)
      await type('hunter2')
      await tap('Send securely')
    })

    assert.equal(started, before + 1, 'its reply was sent, and failed')
    assert.deepEqual(kept, [])
    assert.equal(box.querySelector('input')?.value, '')
    assert.ok(!box.innerHTML.includes('hunter2'))
  }
})

for (const [name, surface] of Object.entries(surfaces)) {
  test(`${name}: an interrupted draft returns with words and picks until discarded`, async () => {
    const request = form(`draft-${name}`)

    await reopen(surface, request)
    await fill()
    await reopen(surface, request, { ...HERE, session: 'another' })
    assert.deepEqual(shown(), BLANK)
    await reopen(surface, request)
    assert.deepEqual(shown(), FILLED)
    assert.match(box.textContent ?? '', /Answer draft restored/)
    assert.equal(sent.length, 0)
    await tap('Discard draft')
    assert.deepEqual(shown(), BLANK)
    await reopen(surface, request)
    assert.deepEqual(shown(), BLANK)
  })
}

for (const [name, surface] of Object.entries(surfaces)) {
  test(`${name}: a correction made after a failed send is what comes back and what is sent`, async () => {
    const request = form(`corrected-${name}`)

    await failToSend(surface, request)
    await tap('Square')
    await type('Pomar in autumn')
    await reopen(surface, request)
    assert.deepEqual(shown(), { picked: ['Square'], words: 'Pomar in autumn', send: true })
    refusal = undefined
    await tap('Send')
    assert.deepEqual(sent[1]?.questions, [{ choices: ['Square'] }, { text: 'Pomar in autumn' }])
  })

  test(`${name}: a correction being typed stays for review when the Bot changes the question`, async () => {
    const request = form(`corrected-live-${name}`)

    await failToSend(surface, request)
    await type('Pomar in autumn')
    await show(surface, { ...request, revision: 2 })
    assert.deepEqual(shown(), { ...BLANK, words: 'Pomar in autumn' })
    assert.equal(sent.length, 1)
  })

  test(`${name}: a correction discarded after a failed send does not come back`, async () => {
    const request = form(`corrected-discarded-${name}`)

    await failToSend(surface, request)
    await type('Pomar in autumn')
    await reopen(surface, request)
    await tap('Discard draft')
    await reopen(surface, request)
    assert.deepEqual(shown(), BLANK)
  })
}

test('a changed question or a change of account invalidates the interrupted draft', async () => {
  const request = form('interrupted')

  await reopen(inInbox, request)
  await fill()
  await reopen(inInbox, { ...request, revision: 2 })
  assert.deepEqual(shown(), BLANK)
  await reopen(inInbox, request)
  assert.deepEqual(shown(), BLANK)
  await fill()
  setStorageAccount('bia@server')
  await reopen(inInbox, request)
  assert.deepEqual(shown(), BLANK)
  setStorageAccount('ana@server')
  await reopen(inInbox, request)
  assert.deepEqual(shown(), BLANK)
})

test('a live revision clears picks and its stored draft while keeping the current editor for review', async () => {
  const request = form('interrupted-while-open')

  await reopen(inInbox, request)
  await fill()
  await show(inInbox, { ...request, revision: 2 })
  assert.deepEqual(shown(), { ...BLANK, words: FILLED.words })
  assert.equal(sent.length, 0)
  await reopen(inInbox, { ...request, revision: 2 })
  assert.deepEqual(shown(), BLANK)
  await reopen(inInbox, request)
  assert.deepEqual(shown(), BLANK)
})

test('an answer sent from another surface clears the draft', async () => {
  const request = form('draft-cross-surface')

  await reopen(inInbox, request)
  await fill()
  await act(async () => {
    await inbox.answerDecision(HERE.team, HERE.session, request.id, { text: 'Final' })
    inbox.settleAnswers([])
  })
  await reopen(inInbox, request)
  assert.deepEqual(shown(), BLANK)
})

test('changing account and revision at once cannot transfer live typing', async () => {
  const request = form('active-account')

  await reopen(inInbox, request)
  await fill()
  setStorageAccount('bia@server')
  try {
    await show(inInbox, { ...request, revision: 2 })
    assert.deepEqual(shown(), BLANK)
    assert.equal(sent.length, 0)
  } finally {
    setStorageAccount('ana@server')
  }
})
