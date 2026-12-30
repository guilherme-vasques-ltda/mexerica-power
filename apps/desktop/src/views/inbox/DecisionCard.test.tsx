import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useRef } from 'react'

import type { AgentConversation, AgentInputRequest } from '../../api/agent-types'
import type { ReactNode } from 'react'

// The live view, as a computer card opens it, without a stream.
mock.module('../useLiveDesktop', () => ({
  useLiveDesktop: () => ({
    host: useRef<HTMLDivElement>(null),
    phase: { kind: 'connected' },
    holding: false,
    hold: () => {},
    retry: () => {},
  }),
}))
// Another computer than the one this window runs on, so the card shows it live.
mock.module('../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: () => null }))
// The team the body is read with, where a cited file needs it.
mock.module('../../components/agent/MessageResponse', () => ({
  MessageResponse: ({ children, teamId }: { children: ReactNode; teamId?: string }) =>
    createElement('div', { 'data-team-id': teamId }, children),
}))

// The files a question attaches, as the ids and team they are read with.
mock.module('../../components/channels/ChannelFiles', () => ({
  PushedFiles: ({ teamId, groupIds }: { teamId: string; groupIds: string[] }) =>
    createElement('div', { 'data-files': groupIds.join(','), 'data-files-team': teamId }),
}))

const { DecisionCard } = await import('./DecisionCard')
const { focusManager, onlineManager, QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')

function setUpDom() {
  const dom = new Window()

  Object.defineProperty(dom.navigator, 'onLine', { configurable: true, value: true })
  const values = {
    window: dom,
    navigator: dom.navigator,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  return dom
}

const conversation = {
  sessionId: 'task-1',
  title: 'Sign-in task',
  canManage: true,
} as AgentConversation
const request: AgentInputRequest = {
  id: 'call-1',
  category: 'computer',
  question: 'Sign in to the staging dashboard',
  body: 'The site wants a sign-in only you can do.',
  options: ["I'm done", 'Skip'],
  desktop: { deviceId: 'box-1', display: 2, title: 'Studio Box' },
  askedAt: '2026-11-30T09:00:00Z',
  status: 'open',
}

test('the Inbox shows a computer question as its computer card, not as a choice', async () => {
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(DecisionCard, {
        teamId: 'team',
        conversation,
        bot: undefined,
        request,
        keys: true,
        onAnswer: () => {},
        onSnooze: () => {},
        onDismiss: () => {},
        onOpenSource: () => {},
      }),
    ),
  )
  const text = container.textContent ?? ''
  const buttons = [...container.querySelectorAll('button')].map((b) => b.textContent)

  assert.match(text, /Computer · Studio Box/)
  assert.ok(buttons.includes('Take over'), `Take over among ${JSON.stringify(buttons)}`)
  // The page's own choice row would number the options, which the computer card never does.
  assert.equal(container.querySelector('h1'), null)
  assert.ok(buttons.includes('Snooze') && buttons.includes('Dismiss'))
  await act(() => root.unmount())
})

test('the Inbox reads a question body with its team, so a file it cites can load', async () => {
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(DecisionCard, {
        teamId: 'team',
        conversation,
        bot: undefined,
        request: {
          id: 'call-2',
          category: 'approval',
          question: 'Ship the new header?',
          body: '![header](https://nuphos.ai/_reply-images/0123456789abcdef01234567)',
          options: ['Ship it', 'Wait'],
          askedAt: '2026-11-30T09:00:00Z',
          status: 'open',
        },
        keys: true,
        onAnswer: () => {},
        onSnooze: () => {},
        onDismiss: () => {},
        onOpenSource: () => {},
      }),
    ),
  )
  const body = [...container.querySelectorAll('[data-team-id]')].find((el) =>
    el.textContent?.includes('_reply-images'),
  )

  assert.equal(body?.getAttribute('data-team-id'), 'team')
  await act(() => root.unmount())
})

test('the Inbox shows the files a question attaches, under its body', async () => {
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(DecisionCard, {
        teamId: 'team',
        conversation,
        bot: undefined,
        request: {
          id: 'call-3',
          category: 'approval',
          question: 'Ship the new header?',
          body: 'The new header, as built.',
          options: ['Ship it', 'Wait'],
          files: ['0123456789abcdef01234567', '89abcdef0123456789abcdef'],
          askedAt: '2026-11-30T09:00:00Z',
          status: 'open',
        },
        keys: true,
        onAnswer: () => {},
        onSnooze: () => {},
        onDismiss: () => {},
        onOpenSource: () => {},
      }),
    ),
  )
  const files = container.querySelector('[data-files]')

  assert.equal(
    files?.getAttribute('data-files'),
    '0123456789abcdef01234567,89abcdef0123456789abcdef',
  )
  assert.equal(files?.getAttribute('data-files-team'), 'team')
  // After the body, before the options.
  const ship = [...container.querySelectorAll('button')].find((b) =>
    b.textContent?.endsWith('Ship it'),
  )

  assert.ok(ship && files?.compareDocumentPosition(ship) === dom.Node.DOCUMENT_POSITION_FOLLOWING)
  await act(() => root.unmount())
})

const suggestion = {
  requestId: 'earlier',
  sessionId: 'task-0',
  title: 'Site da padaria',
  question: 'Which palette should I use?',
  choices: ['Warm'],
  answeredAt: '2026-12-10T12:00:00Z',
}

async function openPreference(
  api: Record<string, unknown> | undefined,
  fields: Partial<AgentInputRequest> = {},
  cached?: typeof suggestion,
) {
  const dom = setUpDom()

  Object.assign(dom, { api })
  queryClient.clear()
  if (cached)
    queryClient.setQueryData(
      queryKeys.answerSuggestion('team', conversation.sessionId, 'call-3', fields.updatedAt),
      cached,
    )
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const answers: unknown[] = []

  // A read settles after the render that asked for it.
  const settle = async () => {
    for (let turn = 0; turn < 3; turn += 1)
      await act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)))
  }

  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(DecisionCard, {
          teamId: 'team',
          conversation,
          bot: undefined,
          request: {
            id: 'call-3',
            category: 'preference',
            question: 'Which palette should I use?',
            options: ['Warm', 'Cool'],
            askedAt: '2026-12-21T09:00:00Z',
            status: 'open',
            ...fields,
          },
          keys: true,
          onAnswer: (answer) => answers.push(answer),
          onSnooze: () => {},
          onDismiss: () => {},
          onOpenSource: () => {},
        }),
      ),
    ),
  )
  await settle()
  const click = async (label: string) => {
    const button = [...container.querySelectorAll('button')].find((b) => b.textContent === label)

    assert.ok(button, label)
    await act(() => button.click())
    await settle()
  }

  return { dom, container, answers, click, settle, close: () => act(() => root.unmount()) }
}

test('a suggested answer shows where it comes from and is sent only once confirmed', async () => {
  const card = await openPreference({ agentAnswerSuggestion: async () => suggestion })
  const text = card.container.textContent ?? ''

  assert.match(text, /Berga suggests: Warm/)
  assert.match(
    text,
    /You answered “Warm” to “Which palette should I use\?” on .*2026.*Site da padaria/,
  )
  assert.deepEqual(card.answers, [])
  await card.click('Use this answer')
  assert.deepEqual(card.answers, [{ choices: ['Warm'], suggestedFrom: 'earlier' }])
  await card.close()
})

test('“Don’t suggest again” hides the suggestion and answers nothing', async () => {
  let muted = false
  const calls: unknown[][] = []
  const card = await openPreference({
    agentAnswerSuggestion: async () => (muted ? null : suggestion),
    agentMuteAnswerSuggestion: async (...args: unknown[]) => {
      calls.push(args)
      muted = args[3] as boolean

      return { ok: true, muted }
    },
  })

  await card.click('Don’t suggest again')
  assert.deepEqual(calls, [['task-1', 'call-3', 'team', true]])
  assert.doesNotMatch(card.container.textContent ?? '', /Berga suggests/)
  assert.deepEqual(card.answers, [])
  await card.close()
})

test('the question reads as before with no suggestion, a failed read or an older app', async () => {
  for (const api of [
    { agentAnswerSuggestion: async () => null },
    {
      agentAnswerSuggestion: async () => {
        throw new Error('offline')
      },
    },
    {},
  ]) {
    const card = await openPreference(api)

    assert.doesNotMatch(card.container.textContent ?? '', /Berga suggests/)
    await card.click('2Cool')
    assert.deepEqual(card.answers, [{ choices: ['Cool'] }])
    await card.close()
  }
})

test('an approval never asks for a suggestion', async () => {
  let asked = 0
  const card = await openPreference(
    {
      agentAnswerSuggestion: async () => {
        asked += 1

        return suggestion
      },
    },
    { category: 'approval' },
  )

  assert.equal(asked, 0)
  assert.doesNotMatch(card.container.textContent ?? '', /Berga suggests/)
  await card.close()
})

test('a recovered period shows the original words and editing needs a separate confirmation', async () => {
  const card = await openPreference(
    {
      agentAnswerSuggestion: async () => ({
        requestId: 'request-period:version',
        source: 'request',
        citation: 'Compare outubro e novembro por região.',
        answeredAt: '2026-12-21T09:00:00Z',
        text: 'outubro e novembro',
      }),
    },
    {
      question: 'Quais meses devo comparar?',
      options: undefined,
      revision: 3,
    },
  )

  assert.match(card.container.textContent ?? '', /From your request on .*2026/)
  assert.equal(
    card.container.querySelector('blockquote')?.textContent,
    'Compare outubro e novembro por região.',
  )
  assert.deepEqual(card.answers, [])
  await card.click('Edit answer')
  assert.equal(card.container.querySelector('input')?.value, 'outubro e novembro')
  assert.deepEqual(card.answers, [])
  await card.click('Cancel')
  assert.deepEqual(card.answers, [])
  await card.click('Edit answer')
  await card.click('Send answer')
  assert.deepEqual(card.answers, [
    {
      text: 'outubro e novembro',
      editedSuggestion: true,
      suggestedFrom: 'request-period:version',
      revision: 3,
    },
  ])
  await card.close()
})

test('reopening with a stale private suggestion hides it while offline or while a new read is pending', async () => {
  const cached = {
    ...suggestion,
    source: 'request',
    citation: 'Compare outubro e novembro.',
  }
  const read = async () => new Promise<null>(() => {})

  await act(async () => onlineManager.setOnline(false))
  try {
    const offline = await openPreference({ agentAnswerSuggestion: read }, {}, cached)

    assert.doesNotMatch(offline.container.textContent ?? '', /Compare outubro/)
    assert.doesNotMatch(offline.container.textContent ?? '', /Berga suggests/)
    await offline.close()
  } finally {
    queryClient.clear()
    await act(async () => onlineManager.setOnline(true))
  }
  const pending = await openPreference({ agentAnswerSuggestion: read }, {}, cached)

  assert.doesNotMatch(pending.container.textContent ?? '', /Compare outubro/)
  assert.doesNotMatch(pending.container.textContent ?? '', /Berga suggests/)
  await pending.close()
})

test('a slow focus refresh preserves the edit only when the same source is revalidated', async () => {
  const original = {
    requestId: 'request-period:version',
    source: 'request',
    citation: 'Compare outubro e novembro por região.',
    answeredAt: '2026-12-21T09:00:00Z',
    text: 'outubro e novembro',
  }
  let response = Promise.resolve(original)
  const card = await openPreference(
    { agentAnswerSuggestion: () => response },
    { question: 'Quais meses devo comparar?', options: undefined },
  )
  const field = () =>
    [...card.container.querySelectorAll('input')].find(
      (input) => input.getAttribute('aria-label') === 'Edit answer',
    )
  const refresh = async (result: typeof original) => {
    const next = Promise.withResolvers<typeof original>()

    response = next.promise
    await act(async () => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    await card.settle()
    assert.equal(field(), undefined)
    assert.equal(card.container.querySelector('blockquote'), null)
    assert.deepEqual(card.answers, [])
    await act(async () => next.resolve(result))
    await card.settle()
  }

  try {
    await card.click('Edit answer')
    await act(async () => {
      const input = field()!

      Object.getOwnPropertyDescriptor(card.dom.HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        'dezembro e janeiro',
      )
      input.dispatchEvent(new card.dom.Event('input', { bubbles: true }))
    })
    assert.equal(field()?.value, 'dezembro e janeiro')
    await refresh(original)
    assert.equal(field()?.value, 'dezembro e janeiro')

    await refresh({ ...original, requestId: 'request-period:next', text: 'março e abril' })
    assert.equal(field(), undefined)
    await refresh(original)
    assert.equal(field(), undefined)
    await card.click('Edit answer')
    assert.equal(field()?.value, original.text)
    assert.deepEqual(card.answers, [])
  } finally {
    await card.close()
    focusManager.setFocused(undefined)
  }
})
