import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BergaOperation, BergaResponse } from './contract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const selected: string[] = []
const modes: number[] = []

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'u1' }) }))
mock.module('../../views/inbox/useInboxQuestions', () => ({
  useInboxQuestions: () => [
    { conversation: { sessionId: 'needs-1' }, request: { id: 'question-7' } },
  ],
}))
mock.module('../../views/inbox/inboxSelection', () => ({
  selectInboxQuestion: (_team: string, id: string) => selected.push(id),
}))
mock.module('../../components/sidebar/sidebarModeStore', () => ({
  setSidebarMode: (_team: string, page: number) => modes.push(page),
}))

const tower = {
  items: [
    {
      sessionId: 'needs-1',
      title: 'Revisar resposta à Aurora',
      botName: 'Inbox',
      botId: 'inbox',
      source: 'bot',
      status: 'working',
      summary: 'Contrato conferido. Nada foi enviado.',
      updatedAt: '2026-12-11T10:00:00Z',
      runtime: 'Mac',
      provider: 'Claude Code',
      owned: true,
    },
    {
      sessionId: 'step-1',
      title: 'Conferir contrato',
      summary: 'Assinatura conferida.',
      source: 'task',
      status: 'done',
      updatedAt: '2026-12-11T09:00:00Z',
      owned: true,
    },
    {
      sessionId: 'tests-1',
      title: 'Executar testes do aplicativo',
      botName: 'Código',
      botId: 'code',
      source: 'task',
      status: 'blocked',
      updatedAt: '2026-12-11T08:00:00Z',
      owned: true,
    },
  ],
  nextCursor: null,
  requests: [
    {
      id: 'req-1',
      title: 'Contrato da Aurora',
      status: 'working',
      createdAt: '2026-12-11T08:00:00Z',
      originSessionId: 'berga-chat',
      canStop: true,
      steps: [
        {
          sessionId: 'step-1',
          botId: 'inbox',
          title: 'Conferir contrato',
          status: 'done',
          route: { reason: 'Mac da equipe por regra do bot.' },
        },
        { botId: 'agenda', title: 'Separar horários', status: 'blocked', reason: 'Agenda offline' },
      ],
    },
  ],
  bots: [
    {
      botId: 'inbox',
      name: 'Inbox',
      summary: 'E-mail',
      ready: true,
      busy: false,
      capabilities: [],
    },
  ],
  proposals: [{ id: 'prop-1', name: 'Agenda', role: 'Consulta horários livres', createdAt: '' }],
  asOf: '2026-12-11T10:00:00Z',
}

let calls: BergaOperation[] = []
let answer: (op: BergaOperation) => BergaResponse

function serve(op: BergaOperation): BergaResponse {
  switch (op.kind) {
    case 'capabilities':
      return { ok: true, value: { berga: 1 } }
    case 'tower':
      return { ok: true, value: tower }
    case 'brief':
    case 'preferences':
      return {
        ok: true,
        value: {
          items: [],
          preferences: {
            calendar: false,
            email: false,
            git: false,
            focus: false,
            quietStart: 22,
            quietEnd: 7,
            timeZone: 'America/Sao_Paulo',
          },
        },
      }
    case 'answer':
      return { ok: true, value: { sessionId: 'new-bot' } }
    case 'chat':
      return { ok: false, status: 409, message: 'No computer' }
    default:
      return { ok: true, value: {} }
  }
}

Object.assign(dom, {
  api: {
    mexericaBerga: (_team: string, op: BergaOperation) => {
      calls.push(op)

      return Promise.resolve(answer(op))
    },
  },
})

const { TowerView } = await import('./TowerView')
const { queryClient } = await import('../../lib/query/client')
const { createRoot } = await import('react-dom/client')

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })

beforeEach(() => {
  queryClient.clear()
  calls = []
  selected.length = 0
  modes.length = 0
  answer = serve
  dom.document.body.innerHTML = ''
})

async function render() {
  const opened: string[] = []
  let inbox = 0
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(TowerView, {
        teamId: 'team1',
        userId: 'u1',
        onOpenConversation: (id: string) => opened.push(id),
        onOpenInbox: () => {
          inbox += 1
        },
      }),
    ),
  )
  await settle()
  await settle()

  const text = () => container.textContent ?? ''
  const button = (name: string) =>
    ([...dom.document.querySelectorAll('button')].find(
      (node) => node.textContent?.trim() === name || node.getAttribute('aria-label') === name,
    ) ??
      [...dom.document.querySelectorAll('[data-tower-row]')].find((node) =>
        node.textContent?.includes(name),
      )) as unknown as HTMLButtonElement | undefined
  const click = async (name: string) => {
    const node = button(name)

    assert.ok(node, `a "${name}" button`)
    await act(async () => node.click())
    await settle()
  }

  return { container, text, button, click, opened, inbox: () => inbox, root }
}

test('groups work by state and lists a request once, with its steps inside', async () => {
  const view = await render()

  assert.match(view.text(), /Control tower/)
  assert.match(view.text(), /Contrato da Aurora/)
  assert.match(view.text(), /1 of 2 steps/)
  // The Inbox has a question on this session, so it needs the person even though the server says working.
  const needs = view.container.querySelector('section[aria-label="Needs you"]')

  assert.match(needs?.textContent ?? '', /Revisar resposta à Aurora/)
  assert.match(
    view.container.querySelector('section[aria-label="Blocked"]')?.textContent ?? '',
    /Executar testes/,
  )
  // The step's own session shows under the request, not again as a loose row.
  assert.equal(view.container.querySelector('section[aria-label="Delivered"]'), null)
  await view.click('Show steps')
  assert.match(view.text(), /Agenda offline/)
  await view.click('Open')
  assert.deepEqual(view.opened, ['step-1'])
  await act(() => view.root.unmount())
})

test('the request detail shows the route and the owned Task report without duplicating a row', async () => {
  const view = await render()

  await view.click('Contrato da Aurora')
  assert.match(view.text(), /Assinatura conferida/)
  assert.match(view.text(), /Mac da equipe por regra do bot/)
  await act(() => view.root.unmount())
})

test('a row opens its details, its work session and its Inbox question', async () => {
  const view = await render()

  await view.click('Revisar resposta à Aurora')
  assert.match(view.text(), /Contrato conferido\. Nada foi enviado\./)
  assert.match(view.text(), /Mac · Claude Code/)
  await view.click('Open work session')
  assert.deepEqual(view.opened, ['needs-1'])
  await view.click('Answer in Inbox')
  assert.deepEqual(selected, ['question-7'])
  assert.deepEqual(modes, [2])
  assert.equal(view.inbox(), 1)
  await act(() => view.root.unmount())
})

test('search narrows the list and says when nothing matches', async () => {
  const view = await render()
  const input = view.container.querySelector(
    'input[aria-label="Search work"]',
  ) as unknown as HTMLInputElement | null

  assert.ok(input)
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set as (
      value: string,
    ) => void

    setter.call(input, 'zzz')
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
  await settle()
  assert.match(view.text(), /No work matches these filters\./)
  await act(() => view.root.unmount())
})

test('a new specialist is created only after an explicit confirmation', async () => {
  const view = await render()

  await view.click('Create without connections')
  assert.equal(
    calls.some((op) => op.kind === 'answer'),
    false,
  )
  await view.click('Create Bot')
  await settle()
  assert.deepEqual(
    calls.filter((op) => op.kind === 'answer'),
    [{ kind: 'answer', id: 'prop-1', accept: true }],
  )
  await act(() => view.root.unmount())
})

test('with no computer, chatting offers to connect one and the tower stays usable', async () => {
  const view = await render()

  await view.click('Chat with BERGA')
  assert.match(view.text(), /BERGA needs a computer with an AI account to chat/)
  assert.match(view.text(), /Contrato da Aurora/)
  assert.deepEqual(view.opened, [])
  await act(() => view.root.unmount())
})

test('an old server shows no tower and never asks for one', async () => {
  answer = (op) =>
    op.kind === 'capabilities' ? { ok: false, status: 404, message: 'Not found' } : serve(op)
  const view = await render()

  assert.match(view.text(), /not available on this server/)
  assert.equal(
    calls.some((op) => op.kind === 'tower'),
    false,
  )
  await act(() => view.root.unmount())
})
