import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AutopilotRule, AutopilotSettings, BergaOperation, BergaResponse } from './contract'
import type { TowerFilter } from './tower-model'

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
let answer: (op: BergaOperation) => BergaResponse | Promise<BergaResponse>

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

const { locale } = await import('../../i18n')
const { TowerCompactFilters } = await import('./TowerCompactFilters')
const { TowerView } = await import('./TowerView')
const { TowerFeed } = await import('./TowerFeed')
const { bergaKeys } = await import('./queries')
const { shortTime } = await import('./labels')
const { editOutcomes, OUTCOMES_KEY } = await import('./outcomes-store')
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

async function render(feed = false) {
  const opened: string[] = []
  const drafts: { id: string; team: string; text: string }[] = []
  let inbox = 0
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  async function show(teamId: string, userId: string) {
    const props = {
      teamId,
      userId,
      onOpenConversation: (id: string) => opened.push(id),
      onOpenAdjustment: (id: string, team: string, text: string) => drafts.push({ id, team, text }),
      onOpenInbox: () => {
        inbox += 1
      },
    }

    await act(() =>
      root.render(
        feed
          ? createElement(TowerFeed, { ...props, expanded: false })
          : createElement(TowerView, props),
      ),
    )
    await settle()
    await settle()
  }

  await show('team1', 'u1')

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

  return { container, text, button, click, opened, drafts, inbox: () => inbox, root, show }
}

test('the Tower asks for review consent and resumes only with an unsent draft', async () => {
  const item = {
    id: 'pending-review',
    conversationId: 'private-agent-chat',
    quote: 'Compare preços e multas.',
    missing: 'multas',
  }
  let enabled = false
  let dismissed = false
  const review = () => ({
    ok: true as const,
    value: { enabled, items: enabled && !dismissed ? [item] : [] },
  })

  answer = (op) => {
    if (op.kind === 'capabilities') return { ok: true, value: { berga: 1, missedRequests: 1 } }
    if (op.kind === 'missedRequests') return review()
    if (op.kind !== 'changeMissedRequests') return serve(op)
    if ('enabled' in op.change) {
      enabled = op.change.enabled

      return review()
    }
    if (op.change.choice === 'resume') return { ok: true, value: { selected: item } }
    dismissed = true

    return review()
  }
  const ui = await render()

  try {
    assert.ok(!ui.text().includes(item.quote))
    await ui.click('Review earlier requests')
    assert.ok(ui.text().includes(item.quote))
    assert.ok(ui.text().includes('May still be missing: multas'))
    await ui.click('Resume')
    assert.deepEqual(ui.drafts, [
      {
        id: item.conversationId,
        team: 'team1',
        text: 'Please cover multas from my previous request.',
      },
    ])
    assert.deepEqual(ui.opened, [])
    await ui.click('Already resolved')
    assert.ok(!ui.text().includes(item.quote))
    await ui.click('Review earlier requests')
    assert.ok(!ui.text().includes(item.quote))
  } finally {
    await act(() => ui.root.unmount())
  }
})

function adjustmentTower(): BergaResponse {
  const original = tower.requests[0]

  return {
    ok: true,
    value: {
      ...tower,
      requests: [
        {
          ...original,
          status: 'done',
          canStop: false,
          canInspectAdjustments: true,
          steps: [
            { ...original.steps[0], index: 0, status: 'done' },
            { ...original.steps[0], index: 1, status: 'done', sessionId: 'namesake' },
          ],
        },
      ],
    },
  }
}

test('the usual tower opens the precise step for editing and ignores a double click', async () => {
  const checked = Promise.withResolvers<BergaResponse>()

  answer = (operation) => {
    if (operation.kind === 'tower') return adjustmentTower()
    if (operation.kind === 'readAdjustments')
      return { ok: true, value: { steps: [{ index: 1, sessionId: 'namesake' }] } }
    if (operation.kind === 'confirmAdjustment') return checked.promise

    return serve(operation)
  }
  const ui = await render(true)

  await ui.click('Contrato da Aurora')
  assert.deepEqual(ui.opened, ['berga-chat'])
  await ui.click('View details')
  const button = ui.button('Request adjustment')

  assert.ok(button)
  const step = button.closest('li')

  assert.ok(step?.textContent?.includes('Conferir contrato'))
  await act(() => {
    button.click()
    button.click()
  })
  assert.equal(calls.filter((op) => op.kind === 'confirmAdjustment').length, 1)
  assert.deepEqual(
    calls.find((op) => op.kind === 'confirmAdjustment'),
    {
      kind: 'confirmAdjustment',
      id: 'req-1',
      index: 1,
      sessionId: 'namesake',
    },
  )
  assert.deepEqual(ui.drafts, [])
  await act(() => checked.resolve({ ok: true, value: { index: 1, sessionId: 'namesake' } }))
  assert.deepEqual(ui.drafts, [{ id: 'namesake', team: 'team1', text: 'Please adjust this work.' }])
  await act(() => ui.root.unmount())
})

test('a refused or late adjustment never opens a draft', async () => {
  let offered = true
  let response: BergaResponse | Promise<BergaResponse> = {
    ok: false,
    status: 409,
    message: 'Unavailable',
  }

  answer = (operation) => {
    if (operation.kind === 'tower') return adjustmentTower()
    if (operation.kind === 'readAdjustments')
      return { ok: true, value: { steps: offered ? [{ index: 0, sessionId: 'step-1' }] : [] } }
    if (operation.kind === 'confirmAdjustment') {
      offered = false

      return response
    }

    return serve(operation)
  }
  const denied = await render(true)

  await denied.click('View details')
  await denied.click('Request adjustment')
  assert.deepEqual(denied.drafts, [])
  assert.equal(denied.button('Request adjustment'), undefined)
  await act(() => denied.root.unmount())
  queryClient.clear()
  offered = true
  const checked = Promise.withResolvers<BergaResponse>()

  response = checked.promise
  const late = await render(true)

  await late.click('View details')
  await late.click('Request adjustment')
  await late.show('team2', 'u2')
  await act(() => checked.resolve({ ok: true, value: { index: 0, sessionId: 'step-1' } }))
  assert.deepEqual(late.drafts, [])
  await act(() => late.root.unmount())
})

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

  await view.click('Show steps')
  assert.match(view.text(), /Agenda offline/)
  await view.click('Contrato da Aurora')
  assert.equal(view.container.querySelector('ol[id^="berga-request-steps"]'), null)
  assert.match(view.text(), /Assinatura conferida/)
  assert.match(view.text(), /Mac da equipe por regra do bot/)
  await act(() => view.root.unmount())
})

test('keeps the expected results of each request and checks them without starting work', async () => {
  const original = tower.requests[0]!

  answer = (op) =>
    op.kind === 'tower'
      ? {
          ok: true,
          value: {
            ...tower,
            requests: [original, { ...original, id: 'req-2', title: 'Outro pedido' }],
          },
        }
      : serve(op)

  const view = await render()

  function checklist() {
    return [...view.container.querySelectorAll('h3')]
      .find((node) => node.textContent === 'Expected results')!
      .closest('section')!
  }

  async function fillTitle(title: string) {
    const input = checklist().querySelector('input:not([type="checkbox"])')!

    await act(() => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set?.call(
        input,
        title,
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
  }

  async function add(title: string) {
    await view.click('Add')
    await fillTitle(title)
    const select = checklist().querySelector('[role="combobox"]')!

    await act(() => select.click())
    const choice = [...dom.document.querySelectorAll('[role="option"]')].find(
      (option) => option.textContent === 'Conferir contrato',
    )

    assert.ok(choice)
    await act(() => choice.click())
    await view.click('Save')
  }

  try {
    await view.click('Contrato da Aurora')
    assert.match(checklist().textContent ?? '', /Your checklist on this device/)
    assert.doesNotMatch(checklist().textContent ?? '', /Conferir contrato/)
    const before = calls.length

    await add('Preços')
    await add('Multas')
    assert.match(checklist().textContent ?? '', /0 of 2 checked/)
    const row = checklist().querySelector('[role="checkbox"][aria-label="Preços"]')!

    await act(() => row.click())
    assert.match(checklist().textContent ?? '', /1 of 2 checked/)
    await act(() => row.click())
    assert.match(checklist().textContent ?? '', /0 of 2 checked/)
    assert.deepEqual(calls.slice(before), [])

    const links = [...checklist().querySelectorAll('button')].filter(
      (button) => button.textContent === 'Open conversation',
    )

    assert.equal(links.length, 2)
    await act(() => links[1]!.click())
    assert.deepEqual(view.opened, ['step-1'])

    await act(() => row.click())
    await view.click('Edit')
    await fillTitle('Preços conferidos de novo')
    await view.click('Save')
    assert.match(checklist().textContent ?? '', /0 of 2 checked/)

    await view.click('Outro pedido')
    assert.doesNotMatch(checklist().textContent ?? '', /Preços/)
    await view.click('Contrato da Aurora')
    assert.match(checklist().textContent ?? '', /Preços conferidos de novo/)
    await view.click('Expected results')
    assert.doesNotMatch(checklist().textContent ?? '', /Preços/)
    await view.click('Expected results')
    assert.match(checklist().textContent ?? '', /Preços conferidos de novo/)

    await view.show('team1', 'u2')
    await view.click('Contrato da Aurora')
    assert.doesNotMatch(checklist().textContent ?? '', /Preços/)
    await view.show('team2', 'u1')
    await view.click('Contrato da Aurora')
    assert.doesNotMatch(checklist().textContent ?? '', /Preços/)
    await view.show('team1', 'u1')
    await view.click('Contrato da Aurora')
    assert.match(checklist().textContent ?? '', /Preços conferidos de novo/)

    await view.click('Edit')
    await act(() => {
      // Another mounted view removes the result being edited.
      assert.ok(
        editOutcomes({ teamId: 'team1', userId: 'u1', requestId: 'req-1' }, (rows) =>
          rows.filter((item) => item.title === 'Multas'),
        ),
      )
    })
    assert.doesNotMatch(checklist().textContent ?? '', /Preços conferidos de novo/)
    assert.ok(view.button('Add'))
  } finally {
    await act(() => view.root.unmount())
    dom.localStorage.removeItem(OUTCOMES_KEY)
  }
})

test('an open detail sits in the center, keeps the request rail clickable and returns with Back', async () => {
  const base = tower.requests[0]

  assert.ok(base)
  const second = {
    ...base,
    id: 'req-2',
    title: 'Publicar resumo',
    status: 'blocked',
    steps: [
      {
        sessionId: 'step-2',
        botId: 'inbox',
        title: 'Revisar textos',
        status: 'blocked',
      },
    ],
  }

  answer = (op) =>
    op.kind === 'tower'
      ? { ok: true, value: { ...tower, requests: [...tower.requests, second] } }
      : serve(op)
  const view = await render()

  assert.ok(view.container.querySelector('[data-tower-overview]'))
  assert.equal(
    view.container.querySelector('h1')?.nextElementSibling?.textContent,
    '1 waiting for you · 1 in progress · 2 blocked',
  )
  assert.match(view.button('Chat with Berga')?.getAttribute('class') ?? '', /bg-action-primary/)
  await view.click('Contrato da Aurora')
  const work = view.container.querySelector<HTMLElement>('[data-tower-work]')
  const detail = view.container.querySelector<HTMLElement>('[data-tower-detail]')
  const content = view.container.querySelector<HTMLElement>('[data-tower-detail-content]')
  const header = view.container.querySelector<HTMLElement>('[data-tower-detail-header]')
  const meta = view.container.querySelector<HTMLElement>('[data-tower-detail-meta]')
  const titleHeading = view.container.querySelector<HTMLElement>('[data-tower-detail-title]')
  const actions = view.container.querySelector<HTMLElement>('[data-tower-detail-actions]')

  assert.ok(work && detail && content && header && meta && titleHeading && actions)
  assert.equal(work.nextElementSibling, detail)
  assert.match(work.getAttribute('class') ?? '', /@\[56rem\]:w-72/)
  assert.match(work.getAttribute('class') ?? '', /@\[56rem\]:bg-surface-panel/)
  assert.match(detail.getAttribute('class') ?? '', /flex-1/)
  assert.match(content.getAttribute('class') ?? '', /mx-auto/)
  assert.match(content.getAttribute('class') ?? '', /max-w-\[54rem\]/)
  assert.equal(view.container.querySelector('[data-tower-overview]'), null)
  assert.equal(detail.querySelector('aside'), null)
  assert.match(header.getAttribute('class') ?? '', /flex-col/)
  assert.equal(header.children[0], meta.parentElement)
  assert.equal(header.children[1], titleHeading)
  assert.equal(header.children[2], actions)
  assert.ok(meta.parentElement?.querySelector('button[aria-label="Close details"]'))
  assert.equal(actions.querySelector('button[aria-label="Close details"]'), null)
  assert.match(meta.textContent ?? '', /In progress/)
  assert.match(meta.textContent ?? '', /1 of 2 completed · 1 waits for you · Created at /)
  assert.ok(
    [...actions.querySelectorAll('button')].some(
      (node) => node.textContent?.trim() === 'Open origin conversation',
    ),
  )
  assert.ok(
    [...actions.querySelectorAll('button')].some(
      (node) => node.textContent?.trim() === 'Ask Berga',
    ),
  )
  const openOrigin = view.button('Open origin conversation')
  const chat = view.button('Chat with Berga')

  assert.match(openOrigin?.getAttribute('class') ?? '', /bg-action-primary/)
  assert.match(chat?.getAttribute('class') ?? '', /bg-surface-raised/)
  assert.doesNotMatch(chat?.getAttribute('class') ?? '', /bg-action-primary/)
  const steps = [
    ...detail.querySelectorAll('section[aria-labelledby="berga-detail-steps"] ol > li'),
  ]
  const stepsList = detail.querySelector('section[aria-labelledby="berga-detail-steps"] ol')

  assert.match(stepsList?.getAttribute('class') ?? '', /divide-y/)
  assert.match(stepsList?.getAttribute('class') ?? '', /divide-line-control\/60/)
  assert.equal(steps.length, 2)
  assert.match(
    steps[0]?.querySelector('p')?.getAttribute('class') ?? '',
    /text-\[14px\] font-semibold/,
  )
  const openConversation = [...(steps[0]?.querySelectorAll('button') ?? [])].find(
    (node) => node.textContent?.trim() === 'Open conversation',
  )

  assert.ok(openConversation)
  assert.match(openConversation.getAttribute('class') ?? '', /text-link/)
  assert.equal(openConversation.parentElement, steps[0]?.querySelector('p')?.parentElement)

  const railRow = (title: string) =>
    [...work.querySelectorAll<HTMLElement>('[data-tower-row]')].find((node) =>
      node.textContent?.includes(title),
    )

  assert.match(railRow('Contrato da Aurora')?.textContent ?? '', /In progress/)
  assert.doesNotMatch(railRow('Contrato da Aurora')?.textContent ?? '', /1 of 2 steps/)
  assert.match(railRow('Publicar resumo')?.textContent ?? '', /Blocked/)

  // The rail stays clickable while the detail is open, and the detail swaps in place.
  await view.click('Publicar resumo')
  assert.equal(view.container.querySelector('[data-tower-detail]'), detail)
  assert.match(detail.textContent ?? '', /Publicar resumo/)
  assert.match(detail.textContent ?? '', /Revisar textos/)

  // Back returns to the list (the narrow-screen path).
  await view.click('Back to the list')
  assert.equal(view.container.querySelector('[data-tower-detail]'), null)
  assert.ok(view.container.querySelector('[data-tower-overview]'))
  assert.match(view.text(), /1 of 2 steps/)
  await act(() => view.root.unmount())
})

test('the narrow rail folds executor and origin into Filters with an active count', async () => {
  const changed: Partial<TowerFilter>[] = []
  const container = dom.document.createElement('div')
  const names = new Map([
    ['inbox', 'Inbox'],
    ['code', 'Código'],
  ])
  const counts = { all: 4, needs: 1, active: 1, blocked: 1, done: 1 }

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const filter = (extra: Partial<TowerFilter> = {}): TowerFilter => ({
    query: '',
    tab: 'all',
    botId: '',
    source: '',
    ...extra,
  })
  const renderFilters = async (value: TowerFilter) => {
    await act(() =>
      root.render(
        createElement(TowerCompactFilters, {
          filter: value,
          counts,
          names,
          change: (next) => changed.push(next),
        }),
      ),
    )
    await settle()
  }
  const filtersButton = () =>
    [...container.querySelectorAll('button')].find((node) => node.textContent?.includes('Filters'))

  try {
    await renderFilters(filter())
    assert.ok(container.querySelector('input[aria-label="Search work"]'))
    assert.ok(container.querySelector('button[aria-label="Filter by state"]'))
    assert.equal(container.querySelector('button[aria-label="Executor"]'), null)
    assert.equal(container.querySelector('button[aria-label="Origin"]'), null)
    const first = filtersButton()

    assert.ok(first)
    assert.doesNotMatch(first.textContent ?? '', /\d/)
    await act(async () => first.click())
    assert.ok(dom.document.body.querySelector('button[aria-label="Executor"]'))
    assert.ok(dom.document.body.querySelector('button[aria-label="Origin"]'))
    assert.match(dom.document.body.textContent ?? '', /Every executor/)
    assert.match(dom.document.body.textContent ?? '', /Every origin/)
    await act(async () => first.click())

    await renderFilters(filter({ botId: 'inbox', source: 'task' }))
    const active = filtersButton()

    assert.ok(active)
    assert.match(active.textContent ?? '', /Filters\s*2/)
    await act(async () => active.click())
    const clear = [...dom.document.body.querySelectorAll('button')].find(
      (node) => node.textContent?.trim() === 'Clear filters',
    )

    assert.ok(clear)
    await act(async () => clear.click())
    assert.deepEqual(changed.at(-1), { botId: '', source: '' })
  } finally {
    await act(() => root.unmount())
  }
})

test('the tower header omits zero counts and keeps only the singular waiting count', async () => {
  answer = (op) =>
    op.kind === 'tower'
      ? { ok: true, value: { ...tower, items: [tower.items[0]], requests: [] } }
      : serve(op)
  const view = await render()

  assert.equal(
    view.container.querySelector('h1')?.nextElementSibling?.textContent,
    '1 waiting for you',
  )
  await act(() => view.root.unmount())
})

test('an available meeting opens the specialist chat without starting a handoff', async () => {
  answer = (op) =>
    op.kind === 'tower'
      ? {
          ok: true,
          value: {
            ...tower,
            bots: [
              {
                ...tower.bots[0]!,
                owned: true,
                meetingJoin: { status: 'team', chat: '/teams/team1/agent/inbox' },
              },
            ],
          },
        }
      : serve(op)
  const view = await render()

  await view.click('Meetings: Open chat')
  assert.deepEqual(view.opened, ['inbox'])
  await act(() => view.root.unmount())
})

test('a legacy tower never offers pause or resume', async () => {
  const view = await render()

  await view.click('Contrato da Aurora')
  assert.equal(view.button('Pause next steps'), undefined)
  assert.equal(view.button('Resume request'), undefined)
  await act(() => view.root.unmount())
})

test('the owner pauses future steps and must confirm a resume without calling stop', async () => {
  let revision = 0

  answer = (op) => {
    if (op.kind === 'capabilities') return { ok: true, value: { berga: 1, requestPause: 1 } }
    if (op.kind === 'pause') revision = 1
    if (op.kind === 'resume') revision = 2
    const pause = {
      id: 'req-1',
      revision,
      state: revision === 1 ? 'pausing' : 'running',
      pendingCount: 1,
      runningCount: 1,
      waitingCount: 0,
      uncertainCount: 0,
      startingCount: 0,
    }

    if (op.kind === 'tower')
      return {
        ok: true,
        value: {
          ...tower,
          requestPause: 1,
          requests: [{ ...tower.requests[0], status: 'running', pause }],
        },
      }
    if (op.kind === 'pause' || op.kind === 'resume') return { ok: true, value: pause }

    return serve(op)
  }
  const view = await render()

  await view.click('Contrato da Aurora')
  await view.click('Pause next steps')
  assert.match(view.text(), /Pausing/)
  await view.click('Resume request')
  assert.equal(revision, 1)
  await view.click('Confirm')
  assert.deepEqual(
    calls.filter((op) => ['pause', 'resume', 'stop'].includes(op.kind)),
    [
      { kind: 'pause', id: 'req-1', expectedRevision: 0 },
      { kind: 'resume', id: 'req-1', expectedRevision: 1 },
    ],
  )
  await act(() => view.root.unmount())
})

test('a full tower keeps the request paused, and cancellation is separate and final', async () => {
  const pause = {
    id: 'req-1',
    revision: 3,
    state: 'paused',
    pendingCount: 1,
    runningCount: 0,
    waitingCount: 0,
    startingCount: 0,
    uncertainCount: 0,
  }

  answer = (op) => {
    if (op.kind === 'capabilities') return { ok: true, value: { berga: 1, requestPause: 1 } }
    if (op.kind === 'tower')
      return {
        ok: true,
        value: {
          ...tower,
          requestPause: 1,
          requests: [{ ...tower.requests[0], status: 'running', pause }],
        },
      }
    if (op.kind === 'resume') return { ok: true, value: { ...pause, state: 'no_slot' } }

    return serve(op)
  }
  const view = await render()

  await view.click('Contrato da Aurora')
  await view.click('Resume request')
  await view.click('Confirm')
  assert.ok(view.button('Resume request'))
  assert.equal(calls.filter((op) => op.kind === 'resume').length, 1)
  await view.click('Cancel request')
  assert.match(dom.document.body.textContent ?? '', /Cancellation is final/)
  await view.click('Back')
  assert.equal(
    calls.some((op) => op.kind === 'stop'),
    false,
  )
  await act(() => view.root.unmount())
})

test('a row opens its details, its work session and its Inbox question', async () => {
  const view = await render()

  await view.click('Revisar resposta à Aurora')
  assert.match(view.text(), /Contrato conferido\. Nada foi enviado\./)
  assert.match(view.text(), /Mac · Claude Code/)
  await view.click('Open work conversation')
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
  await view.click('Create Agent')
  await settle()
  assert.deepEqual(
    calls.filter((op) => op.kind === 'answer'),
    [{ kind: 'answer', id: 'prop-1', accept: true }],
  )
  await act(() => view.root.unmount())
})

test('with no computer, chatting offers to connect one and the tower stays usable', async () => {
  const view = await render()

  await view.click('Chat with Berga')
  assert.match(view.text(), /Berga needs a computer with an AI account to chat/)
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

const handoff = {
  id: 'ac'.repeat(32),
  revision: 4,
  kind: 'handoff',
  status: 'suggested',
  origin: 'Recepção',
  originSessionId: 'origin-chat',
  target: 'Financeiro',
  title: '  Conferir  dezembro  ',
  prompt: `  Linha um\n  ${'x'.repeat(1024)}\n  Fim.  `,
  uses: 0,
  approvedAt: [1, 2, 3, 4, 5].map((day) => `2026-12-0${day}T08:00:00Z`),
}

function withRules(rules: unknown[]): BergaResponse {
  return { ok: true, value: { ...tower, autonomy: { rules, days: 30, maxUses: 10 } } }
}

const decisions = () => calls.filter((op) => op.kind === 'autonomy')
const dialog = () => dom.document.querySelector('[role="alertdialog"]')?.textContent ?? ''

test('without autonomy the tower stays usable and offers no automatic approvals', async () => {
  const view = await render()

  assert.doesNotMatch(view.text(), /Automatic approvals/)
  assert.match(view.text(), /Proposals/)
  await act(() => view.root.unmount())
})

const briefs = () => calls.filter((op) => op.kind === 'brief').length

test('reviewing shows the full handoff, consent is explicit, and enabling refreshes usage before revocation', async () => {
  let status = 'suggested'

  answer = (op) => {
    if (op.kind === 'tower')
      return withRules([
        status === 'suggested'
          ? handoff
          : {
              ...handoff,
              status,
              ...(status === 'revoked' && { title: undefined, prompt: undefined }),
              revision: 5,
              uses: 2,
              lastUsedAt: '2026-12-09T14:00:00Z',
              expiresAt: '2027-01-03T08:00:00Z',
            },
      ])
    if (op.kind === 'autonomy') {
      status = op.decision === 'enable' ? 'active' : 'revoked'

      return { ok: true, value: { ok: true } }
    }

    return serve(op)
  }
  const view = await render()

  assert.match(view.text(), /0 of 1 active/)
  assert.match(view.text(), /5 out of 5 identical handoffs/)
  await view.click('Open origin conversation')
  assert.deepEqual(view.opened, ['origin-chat'])
  await view.click('Review')
  for (const value of [
    handoff.origin,
    handoff.target,
    handoff.title,
    handoff.prompt,
    '10 uses or 30 days',
    'revoke',
    'external access',
    'private conversation',
  ])
    assert.ok(dialog().includes(value), value.slice(0, 40))
  await view.click('Cancel')
  assert.deepEqual(decisions(), [])
  await view.click('Review')
  const before = briefs()

  await view.click('Allow automatically')
  await settle()
  assert.deepEqual(decisions(), [
    { kind: 'autonomy', id: handoff.id, revision: 4, decision: 'enable' },
  ])
  assert.ok(briefs() > before)
  assert.match(view.text(), /1 of 1 active/)
  assert.match(view.text(), /2 of 10 uses/)
  assert.ok(view.text().includes(`Expires ${shortTime('2027-01-03T08:00:00Z')}`))
  assert.ok(view.text().includes(`Last used · ${shortTime('2026-12-09T14:00:00Z')}`))
  await view.click('Turn off')
  assert.match(dialog(), /five new manual approvals/)
  assert.equal(decisions().length, 1)
  await view.click('Confirm')
  await settle()
  assert.deepEqual(decisions()[1], {
    kind: 'autonomy',
    id: handoff.id,
    revision: 5,
    decision: 'revoke',
  })
  assert.match(view.text(), /Revoked/)
  assert.match(view.text(), /0 of 1 active/)
  assert.doesNotMatch(view.text(), /Conferir {2}dezembro/)
  assert.equal(view.button('Turn off'), undefined)
  await act(() => view.root.unmount())
})

test('a read names the lookup and a stale dismissal refreshes without retrying', async () => {
  const read = { ...handoff, kind: 'read', tool: 'berga_directory' }

  answer = (op) => {
    if (op.kind === 'tower') return withRules(decisions().length ? [] : [read])
    if (op.kind === 'autonomy') return { ok: false, status: 409, message: 'Conflict' }

    return serve(op)
  }
  const view = await render()

  await view.click('Review')
  assert.match(dialog(), /List Agents available for handoffs/)
  assert.match(dialog(), /without parameters/)
  assert.doesNotMatch(dialog(), /berga_directory|Financeiro/)
  await view.click('Cancel')
  await view.click('Dismiss')
  assert.deepEqual(decisions(), [])
  await view.click('Confirm')
  await settle()
  assert.deepEqual(decisions(), [
    { kind: 'autonomy', id: read.id, revision: 4, decision: 'dismiss' },
  ])
  assert.equal(view.button('Review'), undefined)
  assert.match(view.text(), /Nothing is approved automatically yet/)
  await act(() => view.root.unmount())
})

test('a changed revision cancels an open review instead of approving a replacement', async () => {
  let revision = 4

  answer = (op) => (op.kind === 'tower' ? withRules([{ ...handoff, revision }]) : serve(op))
  const view = await render()

  await view.click('Review')
  revision += 1
  await act(async () => {
    await queryClient.refetchQueries({ type: 'active' })
  })
  await settle()
  assert.equal(view.button('Allow automatically'), undefined)
  assert.deepEqual(decisions(), [])
  await act(() => view.root.unmount())
})

test('history and inactive rules disclose status but never offer authorization', async () => {
  const rules = ['paused', 'expired', 'exhausted'].map((status, index) => ({
    ...handoff,
    id: String(index).repeat(64),
    status,
    uses: status === 'exhausted' ? 10 : 0,
  }))

  answer = (op) => (op.kind === 'tower' ? withRules(rules) : serve(op))
  const view = await render()

  assert.match(view.text(), /0 of 3 active/)
  assert.match(view.text(), /Paused/)
  assert.match(view.text(), /Expired/)
  assert.match(view.text(), /Use limit reached/)
  assert.doesNotMatch(view.text(), /Conferir {2}dezembro/)
  assert.equal(view.button('Review'), undefined)
  assert.equal(view.button('Turn off'), undefined)
  assert.deepEqual(decisions(), [])
  await act(() => view.root.unmount())
})

test('the per-Bot view explains each state, and looking at it decides nothing', async () => {
  const learning = [4, 3, 1, 0].map((count, index) => ({
    id: String(index).repeat(64),
    kind: 'handoff',
    origin: 'Recepção',
    originSessionId: 'origin-chat',
    target: `Destino ${String(count)}`,
    approvedAt: handoff.approvedAt.slice(0, count),
    changedAt: '2026-12-09T14:00:00Z',
  }))
  const quiet = { ...tower.bots[0], botId: 'quiet', name: 'Arquivo', owned: true }
  const teammate = { ...quiet, botId: 'other', name: 'Bot de outra pessoa', owned: false }
  const rules = ['active', 'paused', 'expired', 'exhausted', 'revoked'].map((status, index) => ({
    ...handoff,
    id: String(index + 4).repeat(64),
    status,
  }))
  const autonomy = { rules, days: 30, maxUses: 10, learning, originIds: ['origin-chat', 'inbox'] }

  answer = (op) =>
    op.kind === 'tower'
      ? { ok: true, value: { ...tower, bots: [quiet, teammate], autonomy } }
      : serve(op)
  const view = await render()
  const panel = dom.document.querySelector('section[aria-label="Automatic approvals"]')
  const text = panel?.textContent ?? ''

  for (const copy of [
    /You allowed it/,
    /settings, connections or access of one of the Agents changed/,
    /The deadline passed/,
    /It reached 10 uses/,
    /You turned it off or declined/,
    /4 of 5 approvals in a row/,
    /the count started again/,
    /More being learned · 1/,
    /No history yet.*30 days.*Arquivo/,
  ])
    assert.match(text, copy)
  assert.doesNotMatch(text, /Bot de outra pessoa|Example: an Agent asks/)
  assert.equal(panel?.querySelectorAll('section[aria-label="Recepção"]').length, 1)
  assert.deepEqual(decisions(), [])
  await act(() => view.root.unmount())
})

test('an older server shows its rules by Bot and claims nothing about the others', async () => {
  answer = (op) => (op.kind === 'tower' ? withRules([handoff]) : serve(op))
  const view = await render()

  assert.ok(dom.document.querySelector('section[aria-label="Recepção"]'))
  assert.doesNotMatch(view.text(), /No history yet|Learning/)
  await act(() => view.root.unmount())
})

test('stalled tasks diagnostic panel stays hidden without autopilot capability', async () => {
  const hidden = await render()

  assert.doesNotMatch(hidden.text(), /Stalled jobs/)
  assert.equal(
    calls.some((op) => op.kind === 'autopilotProposals'),
    false,
  )
  await act(() => hidden.root.unmount())
})

test('stalled tasks diagnostic panel runs read-only checks, opens tasks and dismisses proposals', async () => {
  const id = 'ab'.repeat(32)
  let proposals = [
    {
      id,
      sessionId: 'stalled-1',
      taskTitle: 'Fix login tests',
      verdict: 'nudge',
      reasonCode: 'awaiting_confirmation',
      summary: 'Asked whether to run the unit tests.',
      suggestedReply: 'Yes, run the unit tests.',
      confidence: 'high',
      analyzedAt: '2026-12-13T10:00:00Z',
    },
  ]

  answer = (op) => {
    if (op.kind === 'capabilities') return { ok: true, value: { berga: 1, autopilot: 1 } }
    if (op.kind === 'autopilotProposals') return { ok: true, value: { proposals } }
    if (op.kind === 'autopilotDiagnose')
      return { ok: true, value: { checked: 1, created: 1, failed: 0, proposals } }
    if (op.kind === 'autopilotDismiss') {
      proposals = []

      return { ok: true, value: { ok: true } }
    }

    return serve(op)
  }
  const view = await render()

  assert.match(view.text(), /Stalled jobs/)
  assert.match(view.text(), /Fix login tests/)
  assert.match(view.text(), /Yes, run the unit tests\./)
  assert.match(view.text(), /Diagnostic only/)
  assert.equal(view.container.querySelector('textarea'), null)
  assert.equal(view.button('Send reply'), undefined)
  assert.equal(view.button('Open job')?.getAttribute('aria-label'), 'Open job: Fix login tests')
  assert.equal(
    view.button('Dismiss')?.getAttribute('aria-label'),
    'Dismiss proposal: Fix login tests',
  )
  await view.click('Check now')
  await settle()
  assert.equal(
    calls.some((op) => op.kind === 'autopilotDiagnose'),
    true,
  )
  assert.match(view.text(), /Checked 1 job · 1 to review/)
  await view.click('Open job')
  assert.deepEqual(view.opened, ['stalled-1'])
  await view.click('Dismiss')
  await settle()
  assert.deepEqual(
    calls.filter((op) => op.kind === 'autopilotDismiss'),
    [{ kind: 'autopilotDismiss', id }],
  )
  assert.doesNotMatch(view.text(), /Fix login tests/)
  assert.equal(
    calls.some((op) => op.kind === 'autopilotSend'),
    false,
  )
  await act(() => view.root.unmount())
})

test('stalled tasks panel surfaces total failure, partial failure, runtime errors and list retry', async () => {
  const id = 'ef'.repeat(32)
  let listFailed = true
  let diagnoseReply:
    { ok: true; value: unknown } | { ok: false; status: number; code?: string; message: string } = {
    ok: true,
    value: { checked: 2, created: 0, failed: 2, proposals: [] },
  }

  answer = (op) => {
    if (op.kind === 'capabilities') return { ok: true, value: { berga: 1, autopilot: 1 } }
    if (op.kind === 'autopilotProposals') {
      if (listFailed) return { ok: false, status: 503, message: 'down' }

      return {
        ok: true,
        value: {
          proposals: [
            {
              id,
              sessionId: 'stalled-2',
              taskTitle: 'Build check',
              verdict: 'needs_user',
              reasonCode: 'needs_decision',
              summary: 'Needs confirmation.',
              confidence: 'high',
              analyzedAt: '2026-12-13T10:00:00Z',
            },
          ],
        },
      }
    }
    if (op.kind === 'autopilotDiagnose') return diagnoseReply

    return serve(op)
  }
  const view = await render()

  assert.match(view.text(), /Could not load stalled jobs\./)
  listFailed = false
  await view.click('Retry')
  await settle()
  assert.match(view.text(), /Build check/)

  // Total failure never reports "nothing needs attention".
  await view.click('Check now')
  await settle()
  assert.match(view.text(), /Could not check stalled jobs\./)
  assert.doesNotMatch(view.text(), /nothing needs attention/)

  // Partial failure surfaces failed count.
  diagnoseReply = { ok: true, value: { checked: 3, created: 1, failed: 1, proposals: [] } }
  await view.click('Check now')
  await settle()
  assert.match(view.text(), /Checked 2 jobs · 1 to review \(1 failed\)/)

  // Specific 409 runtime code surfaces actionable message.
  diagnoseReply = {
    ok: false,
    status: 409,
    code: 'berga_runtime_offline',
    message: 'offline',
  }
  await view.click('Check now')
  await settle()
  assert.match(view.text(), /The computer running Berga is offline\./)

  diagnoseReply = {
    ok: false,
    status: 409,
    code: 'berga_runtime_unsupported',
    message: 'unsupported',
  }
  await view.click('Check now')
  await settle()
  assert.match(view.text(), /Update your computer or turn on IA do Mexerica/)
  await act(() => view.root.unmount())
})

test('assisted replies require an explicit nonblank edit or suggestion and retain edits on refusal', async () => {
  const id = 'ab'.repeat(32)
  const sentCalls: BergaOperation[] = []
  let openProposals = [
    {
      id,
      sessionId: 'stalled-assisted',
      taskTitle: 'Patch API routes',
      verdict: 'nudge',
      reasonCode: 'awaiting_confirmation',
      summary: 'Waiting to run backend tests.',
      suggestedReply: 'Yes, run backend tests.',
      confidence: 'high',
      analyzedAt: '2026-12-13T10:00:00Z',
    },
  ]
  let sendResponse: BergaResponse | Promise<BergaResponse>

  answer = (op) => {
    if (op.kind === 'capabilities')
      return { ok: true, value: { berga: 1, autopilot: 1, autopilotAssisted: 1 } }
    if (op.kind === 'autopilotProposals') return { ok: true, value: { proposals: openProposals } }
    if (op.kind === 'autopilotSend') {
      sentCalls.push(op)
      if ('ok' in sendResponse && sendResponse.ok) openProposals = []

      return sendResponse
    }

    return serve(op)
  }
  const view = await render()
  const textarea = view.container.querySelector('textarea') as HTMLTextAreaElement | null

  assert.ok(textarea)
  assert.equal(textarea.value, 'Yes, run backend tests.')
  assert.match(view.text(), /Nothing is sent until you click Send reply\./)
  assert.equal(
    view.button('Send reply')?.getAttribute('aria-label'),
    'Send reply to Patch API routes',
  )

  const setValue = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

  assert.ok(setValue)
  const edit = (value: string) =>
    act(() => {
      setValue.call(textarea, value)
      textarea.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })

  assert.equal(textarea.maxLength, 500)
  for (const blank of ['', '  \t\n  ']) {
    await edit(blank)
    assert.equal(view.button('Send reply')?.disabled, true)
    await view.click('Send reply')
  }
  const reply = 'Run only the API tests.\nSkip deployment.'

  await edit(`  ${reply}  `)
  assert.equal(view.button('Send reply')?.disabled, false)
  assert.equal(sentCalls.length, 0)
  const expected = { kind: 'autopilotSend', id, reply, locale }
  const pending = Promise.withResolvers<BergaResponse>()

  sendResponse = pending.promise
  await view.click('Send reply')
  assert.deepEqual(sentCalls, [expected])
  assert.equal(textarea.disabled, true)
  assert.equal(view.button('Sending…')?.disabled, true)
  assert.equal(view.button('Dismiss')?.disabled, true)
  await view.click('Sending…')
  assert.equal(sentCalls.length, 1)
  await act(async () => {
    pending.resolve({ ok: false, status: 409, code: 'berga_autopilot_busy', message: 'busy' })
    await pending.promise
  })
  await settle()
  assert.match(view.text(), /This job is busy or has queued messages\./)
  assert.equal(textarea.disabled, false)

  const refusals = [
    [409, 'stale', /This job changed since the check/],
    [409, 'privacy_changed', /no longer private or uses Full Access/],
    [409, 'already_sent', /A reply was already sent/],
    [409, 'sending', /A reply is already being sent/],
    [409, 'closed', /This proposal is already closed/],
    [503, 'unavailable', /Could not confirm the job is idle/],
    [503, 'timeout', /Sending is taking longer than expected/],
    [504, 'timeout', /Sending is taking longer than expected/],
  ] as const

  for (const [status, reason, notice] of refusals) {
    sendResponse = {
      ok: false,
      status,
      code: `berga_autopilot_${reason}`,
      message: 'raw server text',
    }
    await view.click('Send reply')
    assert.match(view.text(), notice)
    assert.doesNotMatch(view.text(), /raw server text|Reply sent to Patch API routes/)
    assert.equal(textarea.value, `  ${reply}  `)
    assert.equal(view.button('Send reply')?.disabled, false)
  }

  // Next click succeeds -> proposal disappears after invalidation and receipt is confirmed.
  sendResponse = {
    ok: true,
    value: {
      ok: true,
      id,
      sessionId: 'stalled-assisted',
      messageId: `berga-autopilot-${id}`,
      sentAt: '2026-12-13T12:00:00Z',
      mode: 'assisted',
    },
  }
  await view.click('Send reply')
  await settle()
  assert.deepEqual(
    sentCalls,
    Array.from({ length: refusals.length + 2 }, () => expected),
  )
  assert.equal(view.container.querySelector('textarea'), null)
  assert.doesNotMatch(view.text(), /Waiting to run backend tests\./)
  assert.match(view.text(), /Reply sent to Patch API routes/)
  await act(() => view.root.unmount())
})

test('an assisted server without schedule capability never receives a settings request', async () => {
  answer = (op) => {
    if (op.kind === 'capabilities')
      return { ok: true, value: { berga: 1, autopilot: 1, autopilotAssisted: 1 } }
    if (op.kind === 'autopilotProposals') return { ok: true, value: { proposals: [] } }

    return serve(op)
  }
  const view = await render()

  assert.ok(view.button('Check now'))
  assert.equal(view.button('Schedule'), undefined)
  assert.equal(view.button('Automatic checks'), undefined)
  assert.ok(
    !calls.some((op) => op.kind === 'autopilotSettings' || op.kind === 'autopilotSetSettings'),
  )
  await act(() => view.root.unmount())
})

test('schedule opt-in, conflict refresh, pause and cadence use the latest revision without sending', async () => {
  const savedPatches: BergaOperation[] = []
  let currentSettings: AutopilotSettings = {
    scheduleEnabled: false,
    paused: false,
    intervalMinutes: 30,
    dailyScanLimit: 8,
    scansToday: 0,
    scansRemainingToday: 8,
    autonomousEnabled: false,
    dailyAutoSendLimit: 3,
    cooldownMinutes: 60,
    autoSendsToday: 0,
    autoSendsRemainingToday: 3,
    revision: 0,
    quietNow: false,
    focusNow: false,
  }
  let conflictOnce = false

  answer = (op) => {
    if (op.kind === 'capabilities')
      return {
        ok: true,
        value: { berga: 1, autopilot: 1, autopilotAssisted: 1, autopilotSchedule: 1 },
      }
    if (op.kind === 'autopilotProposals') return { ok: true, value: { proposals: [] } }
    if (op.kind === 'autopilotSettings') return { ok: true, value: currentSettings }
    if (op.kind === 'autopilotSetSettings') {
      savedPatches.push(op)
      if (conflictOnce) {
        conflictOnce = false
        currentSettings = { ...currentSettings, revision: 4, paused: true, dailyScanLimit: 7 }

        return {
          ok: false,
          status: 409,
          code: 'berga_autopilot_settings_conflict',
          message: 'conflict',
        }
      }
      currentSettings = {
        ...currentSettings,
        ...op.settings,
        revision: currentSettings.revision + 1,
        scansToday: 2,
        scansRemainingToday: (op.settings.dailyScanLimit ?? currentSettings.dailyScanLimit) - 2,
      }

      return { ok: true, value: currentSettings }
    }

    return serve(op)
  }

  const view = await render()

  assert.ok(view.button('Schedule'))
  await view.click('Schedule')
  await settle()
  assert.match(view.text(), /Automatic checks/)
  assert.match(view.text(), /Nothing is sent automatically\./)
  // The schedule says the task text goes to the AI and what it costs.
  assert.match(view.text(), /sends the text of up to 3 stalled private jobs to the AI/)
  assert.match(view.text(), /uses your AI account or your team’s plan \(up to \d+ checks a day\)/)

  const enableSwitch = view.container.querySelector(
    'button[role="switch"][aria-label="Automatic checks"]',
  ) as HTMLButtonElement | null

  assert.ok(enableSwitch)
  assert.equal(enableSwitch.getAttribute('aria-checked'), 'false')
  await act(async () => {
    enableSwitch.click()
  })
  await settle()
  assert.deepEqual(savedPatches, [
    { kind: 'autopilotSetSettings', settings: { revision: 0, locale, scheduleEnabled: true } },
  ])
  assert.match(view.text(), /2 of 8 checks today/)

  // Optimistic revision conflict refreshes cleanly and surfaces info notice.
  conflictOnce = true
  const pauseSwitch = view.container.querySelector(
    'button[role="switch"][aria-label="Pause automatic checks"]',
  ) as HTMLButtonElement | null

  assert.ok(pauseSwitch)
  await act(async () => {
    pauseSwitch.click()
  })
  await settle()
  assert.match(view.text(), /Settings changed elsewhere\. Refreshed\./)

  assert.equal(calls.filter((op) => op.kind === 'autopilotSettings').length, 2)
  assert.equal(pauseSwitch.getAttribute('aria-checked'), 'true')
  assert.match(view.text(), /Automatic checks are paused/)
  assert.match(view.text(), /7 per day/)
  await view.click('Pause automatic checks')
  assert.match(view.text(), /2 of 7 checks today/)
  const select = async (label: string, value: string) => {
    await view.click(label)
    const option = [...dom.document.querySelectorAll('[role="option"]')].find(
      (item) => item.textContent === value,
    )

    assert.ok(option, value)
    await act(() => option.click())
    await settle()
  }

  await select('Check every', 'Every 2 hours')
  await select('Daily check limit', '24 per day')
  await view.click('Pause automatic checks')
  assert.match(view.text(), /Automatic checks are paused/)
  assert.deepEqual(
    savedPatches.slice(1),
    [
      { revision: 1, locale, paused: true },
      { revision: 4, locale, paused: false },
      { revision: 5, locale, intervalMinutes: 120 },
      { revision: 6, locale, dailyScanLimit: 24 },
      { revision: 7, locale, paused: true },
    ].map((settings) => ({ kind: 'autopilotSetSettings', settings })),
  )
  assert.ok(!calls.some((op) => op.kind === 'autopilotSend' || op.kind === 'autopilotDiagnose'))
  await view.click('Pause automatic checks')

  await view.click('Schedule')
  await settle()
  assert.match(view.text(), /Automatic checks on · 2 of 24 today/)
  await act(() => view.root.unmount())
})

test('schedule summary and details reflect quiet, focus, cap and offline responses', async () => {
  const settings: AutopilotSettings = {
    scheduleEnabled: true,
    paused: false,
    intervalMinutes: 15,
    dailyScanLimit: 4,
    scansToday: 4,
    scansRemainingToday: 0,
    autonomousEnabled: false,
    dailyAutoSendLimit: 3,
    cooldownMinutes: 60,
    autoSendsToday: 0,
    autoSendsRemainingToday: 3,
    revision: 3,
    quietNow: true,
    focusNow: true,
  }

  answer = (op) => {
    if (op.kind === 'capabilities')
      return { ok: true, value: { berga: 1, autopilot: 1, autopilotSchedule: 1 } }
    if (op.kind === 'autopilotProposals') return { ok: true, value: { proposals: [] } }
    if (op.kind === 'autopilotSettings') return { ok: true, value: settings }

    return serve(op)
  }
  const view = await render()
  const refresh = async (patch: Partial<AutopilotSettings>) => {
    Object.assign(settings, patch)
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: bergaKeys.autopilotSettings('team1', 'u1') })
    })
    await settle()
  }

  assert.match(view.text(), /Waiting for Focus mode to end/)
  await refresh({ focusNow: false })
  assert.match(view.text(), /Waiting for quiet hours to end/)
  await view.click('Schedule')
  assert.match(view.text(), /Waiting for quiet hours to end/)
  await refresh({ quietNow: false })
  assert.match(view.text(), /Daily check limit reached \(4\/4\)/)
  await refresh({ scansToday: 0, scansRemainingToday: 4, lastSkipReason: 'runtime_unavailable' })
  assert.match(view.text(), /Last check skipped: computer or AI account unavailable/)
  assert.match(view.text(), /0 of 4 checks today/)
  assert.ok(!calls.some((op) => op.kind === 'autopilotSetSettings'))
  await act(() => view.root.unmount())
})

const autoSettings: AutopilotSettings = {
  scheduleEnabled: true,
  paused: false,
  intervalMinutes: 30,
  dailyScanLimit: 8,
  scansToday: 1,
  scansRemainingToday: 7,
  autonomousEnabled: false,
  dailyAutoSendLimit: 3,
  cooldownMinutes: 60,
  autoSendsToday: 1,
  autoSendsRemainingToday: 2,
  revision: 2,
  quietNow: false,
  focusNow: false,
}

test('checks paused over unread notices say why, resume from the panel and show in the activity', async () => {
  const saved: BergaOperation[] = []
  let settings: Record<string, unknown> = {
    ...autoSettings,
    paused: true,
    pausedReason: 'unread_notices',
    pausedAt: '2026-12-20T12:00:00Z',
    pausedUnread: 5,
    unreadPauseLimit: 5,
    unreadPauseDays: 3,
  }

  answer = (op) => {
    if (op.kind === 'capabilities')
      return { ok: true, value: { berga: 1, autopilot: 1, autopilotSchedule: 1 } }
    if (op.kind === 'autopilotProposals') return { ok: true, value: { proposals: [] } }
    if (op.kind === 'autopilotSettings') return { ok: true, value: settings }
    if (op.kind === 'autopilotAudit')
      return {
        ok: true,
        value: {
          entries: [],
          events: [
            { id: 'e1', event: 'paused_unread', unread: 5, createdAt: '2026-12-20T12:00:00Z' },
            {
              id: 'e2',
              event: 'late_round',
              dueAt: '2026-12-19T02:00:00Z',
              createdAt: '2026-12-19T12:00:00Z',
            },
            { id: 'e3', event: 'from_the_future', createdAt: '2026-12-19T12:00:00Z' },
          ],
        },
      }
    if (op.kind === 'autopilotSetSettings') {
      saved.push(op)
      const { pausedReason: _reason, pausedAt: _at, pausedUnread: _unread, ...rest } = settings

      settings = {
        ...rest,
        ...op.settings,
        revision: Number(rest.revision) + 1,
        lastScanDueAt: '2026-12-19T02:00:00Z',
      }

      return { ok: true, value: settings }
    }

    return serve(op)
  }
  const view = await render()

  assert.match(view.text(), /the latest notices were not opened\. Unread: 5\./)
  await view.click('Activity')
  await settle()
  assert.match(view.text(), /A check ran late\. It was due /)
  await view.click('Activity')
  await view.click('Resume')
  await settle()
  assert.deepEqual(saved, [
    { kind: 'autopilotSetSettings', settings: { revision: 2, locale, paused: false } },
  ])
  assert.doesNotMatch(view.text(), /were not opened/)
  assert.match(view.text(), /A check ran late\. It was due /)
  assert.equal(view.button('Resume'), undefined)

  await view.click('Schedule')
  await view.click('Unread notices before pausing')
  const never = [...dom.document.querySelectorAll('[role="option"]')].find(
    (item) => item.textContent === 'Never pause over unread notices',
  )

  assert.ok(never)
  await act(() => never.click())
  await settle()
  assert.deepEqual(saved.at(-1), {
    kind: 'autopilotSetSettings',
    settings: { revision: 3, locale, unreadPauseLimit: 0 },
  })
  assert.doesNotMatch(view.text(), /Unread for 3 days/)
  await act(() => view.root.unmount())
})

test('a server without the unread pause offers no control for it', async () => {
  answer = (op) => {
    if (op.kind === 'capabilities')
      return { ok: true, value: { berga: 1, autopilot: 1, autopilotSchedule: 1 } }
    if (op.kind === 'autopilotProposals') return { ok: true, value: { proposals: [] } }
    if (op.kind === 'autopilotSettings')
      return { ok: true, value: { ...autoSettings, paused: true } }

    return serve(op)
  }
  const view = await render()

  assert.match(view.text(), /Automatic checks are paused\./)
  assert.equal(view.button('Resume'), undefined)
  assert.equal(view.button('Activity'), undefined)
  await view.click('Schedule')
  assert.doesNotMatch(view.text(), /Pause when notices go unread/)
  await act(() => view.root.unmount())
})

test('bounded autonomous replies require explicit consent, offer instant pause, and show activity receipts', async () => {
  const proposalId = 'ab'.repeat(32)
  const savedPatches: Extract<BergaOperation, { kind: 'autopilotSetSettings' }>[] = []
  let currentSettings = autoSettings

  answer = (op) => {
    if (op.kind === 'capabilities')
      return {
        ok: true,
        value: {
          berga: 1,
          autopilot: 1,
          autopilotAssisted: 1,
          autopilotSchedule: 1,
          autopilotAuto: 1,
        },
      }
    if (op.kind === 'autopilotProposals') return { ok: true, value: { proposals: [] } }
    if (op.kind === 'autopilotSettings') return { ok: true, value: currentSettings }
    if (op.kind === 'autopilotAudit')
      return {
        ok: true,
        value: {
          entries: [
            {
              id: 'aud-1',
              proposalId,
              sessionId: 'sess-auto-1',
              taskTitle: 'Auto continued task',
              mode: 'auto',
              outcome: 'sent_auto',
              reasonCode: 'awaiting_confirmation',
              messageId: `berga-autopilot-${proposalId}`,
              createdAt: '2026-12-13T14:00:00Z',
            },
          ],
        },
      }
    if (op.kind === 'autopilotSetSettings') {
      savedPatches.push(op)
      currentSettings = {
        ...currentSettings,
        ...op.settings,
        revision: currentSettings.revision + 1,
      }

      return { ok: true, value: currentSettings }
    }

    return serve(op)
  }

  const view = await render()

  await view.click('Schedule')
  await settle()
  assert.match(view.text(), /Bounded automatic replies/)

  // Flipping the switch opens the explicit consent dialog without saving yet.
  const autoSwitch = view.container.querySelector(
    'button[role="switch"][aria-label="Bounded automatic replies"]',
  ) as HTMLButtonElement | null

  assert.ok(autoSwitch)
  await act(async () => {
    autoSwitch.click()
  })
  await settle()
  assert.equal(savedPatches.length, 0)
  assert.match(dom.document.body.textContent ?? '', /Turn on bounded automatic replies\?/)
  assert.match(
    dom.document.body.textContent ?? '',
    /sends a fixed “continue” or “try again” message/,
  )
  assert.match(dom.document.body.textContent ?? '', /never sends text written by AI/)
  assert.match(dom.document.body.textContent ?? '', /3 replies per day/)
  assert.match(dom.document.body.textContent ?? '', /Full Access/)

  // Confirming consent saves autonomousEnabled: true and stops claiming nothing is sent automatically.
  const confirmButton = [...dom.document.querySelectorAll('button')].find(
    (btn) => btn.textContent?.trim() === 'Turn on automatic replies',
  ) as HTMLButtonElement | undefined

  assert.ok(confirmButton)
  await act(async () => {
    confirmButton.click()
  })
  await settle()
  assert.deepEqual(savedPatches, [
    { kind: 'autopilotSetSettings', settings: { revision: 2, locale, autonomousEnabled: true } },
  ])
  assert.match(view.text(), /1 of 3 automatic replies today/)
  assert.match(view.text(), /Bounded automatic replies are on below\./)
  assert.match(view.text(), /No proposals waiting for review\. Bounded automatic replies are on/)
  assert.doesNotMatch(view.text(), /Nothing is sent automatically\./)

  await view.click('Daily automatic reply limit')
  const options = [...dom.document.querySelectorAll('[role="option"]')]
  const singular = options.find((item) => item.textContent === '1 reply per day')

  assert.ok(singular)
  assert.ok(options.some((item) => item.textContent === '3 replies per day'))
  assert.deepEqual(
    options.map((item) => item.textContent),
    ['1 reply per day', '2 replies per day', '3 replies per day'],
  )
  await act(() => singular.click())
  await settle()
  assert.match(view.text(), /1 reply per day/)

  // Collapsing settings surfaces the 1-click Pause kill-switch button right in the panel.
  await view.click('Schedule')
  await settle()
  assert.match(view.text(), /Bounded automatic replies on · 1 of 1 replies today/)
  await view.click('Pause')
  await settle()
  assert.deepEqual(savedPatches.at(-1), {
    kind: 'autopilotSetSettings',
    settings: { revision: 4, locale, paused: true },
  })
  assert.match(view.text(), /Automatic checks are paused/)
  assert.match(view.text(), /Nothing is sent automatically\./)

  // Opening Activity shows recent audit receipts with an Open task action.
  await view.click('Activity')
  await settle()
  assert.match(view.text(), /Auto continued task/)
  assert.match(view.text(), /Sent automatically/)
  await view.click('Open job')
  assert.deepEqual(view.opened, ['sess-auto-1'])
  await act(() => view.root.unmount())
})

test('a schedule-only server can still pause checks without exposing autonomy', async () => {
  answer = (op) => {
    if (op.kind === 'capabilities')
      return { ok: true, value: { berga: 1, autopilot: 1, autopilotSchedule: 1 } }
    if (op.kind === 'autopilotProposals') return { ok: true, value: { proposals: [] } }
    if (op.kind === 'autopilotSettings' || op.kind === 'autopilotSetSettings')
      return {
        ok: true,
        value: {
          scheduleEnabled: true,
          paused: op.kind === 'autopilotSetSettings',
          revision: 2,
          intervalMinutes: 30,
          dailyScanLimit: 8,
        },
      }

    return serve(op)
  }
  const view = await render()

  await view.click('Schedule')
  assert.doesNotMatch(view.text(), /Bounded automatic replies/)
  assert.equal(view.button('Pause'), undefined)
  await view.click('Pause automatic checks')
  assert.match(view.text(), /Automatic checks are paused/)
  assert.deepEqual(
    calls.filter((op) => op.kind === 'autopilotSetSettings'),
    [{ kind: 'autopilotSetSettings', settings: { revision: 2, locale, paused: true } }],
  )
  await act(() => view.root.unmount())
})

for (const [code, notice] of [
  ['berga_autopilot_auto_disabled', 'Bounded automatic replies are disabled on this server.'],
  ['berga_autopilot_settings_conflict', 'Settings changed elsewhere. Refreshed.'],
] as const) {
  test(`cancel never saves and ${code} refreshes while keeping consent open with the error`, async () => {
    let revision = 2

    answer = (op) => {
      if (op.kind === 'capabilities')
        return {
          ok: true,
          value: { berga: 1, autopilot: 1, autopilotSchedule: 1, autopilotAuto: 1 },
        }
      if (op.kind === 'autopilotProposals') return { ok: true, value: { proposals: [] } }
      if (op.kind === 'autopilotSettings') return { ok: true, value: { ...autoSettings, revision } }
      if (op.kind === 'autopilotSetSettings') {
        revision++

        return { ok: false, status: 409, code, message: 'Consent refused' }
      }

      return serve(op)
    }
    const view = await render()
    const writes = () => calls.filter((op) => op.kind === 'autopilotSetSettings')

    await view.click('Schedule')
    await view.click('Bounded automatic replies')
    await view.click('Cancel')
    assert.equal(writes().length, 0)
    assert.equal(view.button('Turn on automatic replies'), undefined)
    await view.click('Bounded automatic replies')
    await view.click('Turn on automatic replies')
    await settle()
    assert.equal(writes().length, 1)
    assert.equal(calls.filter((op) => op.kind === 'autopilotSettings').length, 2)
    assert.ok(view.text().includes(notice))
    assert.ok(view.button('Turn on automatic replies'))
    assert.match(
      dom.document.querySelector('[role="alertdialog"]')?.textContent ?? '',
      /Consent refused/,
    )
    await view.click('Turn on automatic replies')
    assert.equal(writes()[1]?.settings.revision, 3)
    await view.click('Cancel')
    await act(() => view.root.unmount())
  })
}

test('singular consent and paused or disabled copy stay consistent with the empty list', async () => {
  let settings = { ...autoSettings, dailyAutoSendLimit: 1 }

  answer = (op) => {
    if (op.kind === 'capabilities')
      return { ok: true, value: { berga: 1, autopilot: 1, autopilotSchedule: 1, autopilotAuto: 1 } }
    if (op.kind === 'autopilotProposals') return { ok: true, value: { proposals: [] } }
    if (op.kind === 'autopilotSettings') return { ok: true, value: settings }
    if (op.kind === 'autopilotSetSettings') {
      settings = { ...settings, ...op.settings, revision: settings.revision + 1 }

      return { ok: true, value: settings }
    }

    return serve(op)
  }
  const view = await render()

  await view.click('Schedule')
  await view.click('Bounded automatic replies')
  const consent = dom.document.querySelector('[role="alertdialog"]')?.textContent

  await view.click('Turn on automatic replies')
  assert.doesNotMatch(view.text(), /Nothing is sent automatically\./)
  await view.click('Pause')
  const paused = view.text()

  await view.click('Pause automatic checks')
  assert.doesNotMatch(view.text(), /Nothing is sent automatically\./)
  await view.click('Bounded automatic replies')
  const disabled = view.text()

  await act(() => view.root.unmount())
  for (const copy of [paused, disabled]) {
    assert.doesNotMatch(copy, /Bounded automatic replies are on/)
    assert.equal(copy.match(/Nothing is sent automatically\./gu)?.length, 2)
  }
  assert.match(consent ?? '', /1 reply per day/)
})

const suggestedRule: AutopilotRule = {
  id: 'cd'.repeat(32),
  kind: 'boundary' as const,
  status: 'suggested' as const,
  title: 'Ask before sensitive actions',
  instruction: 'Prefer needs_user when a task involves billing or deploys.',
  evidence: [
    {
      sessionId: 'sess-evidence-1',
      at: '2026-12-13T12:00:00Z',
      text: 'Always ask me before touching billing.',
    },
  ],
  revision: 1,
  createdAt: '2026-12-13T12:00:00Z',
  updatedAt: '2026-12-13T12:00:00Z',
}

test('operational rules panel learns from private tasks, links evidence, enables, revokes, and respects memory pause', async () => {
  const ruleId = suggestedRule.id
  let rulesState: AutopilotRule[] = []
  let memoryPaused = false
  const ruleDecisions: unknown[] = []

  answer = (op) => {
    if (op.kind === 'capabilities') {
      return { ok: true, value: { berga: 1, autopilot: 1, autopilotRules: 1 } }
    }
    if (op.kind === 'autopilotProposals') return { ok: true, value: { proposals: [] } }
    if (op.kind === 'autopilotRules') {
      return {
        ok: true,
        value: {
          rules: rulesState.filter((r) => r.status === 'suggested' || r.status === 'enabled'),
          maxEnabled: 12,
          memoryPaused,
        },
      }
    }
    if (op.kind === 'autopilotSuggestRules') {
      rulesState = [{ ...suggestedRule }]

      return {
        ok: true,
        value: { suggested: 1, rules: rulesState, maxEnabled: 12, memoryPaused },
      }
    }
    if (op.kind === 'autopilotAnswerRule') {
      ruleDecisions.push(op)
      if (op.decision === 'enable') {
        rulesState = [{ ...suggestedRule, status: 'enabled', revision: 2 }]
      } else if (op.decision === 'revoke') {
        rulesState = [{ ...suggestedRule, status: 'revoked', revision: 3 }]
      }

      return { ok: true, value: { ok: true, rule: rulesState[0] } }
    }

    return serve(op)
  }

  const view = await render()

  assert.ok(view.button('Rules'))
  await view.click('Rules')
  await settle()
  assert.match(view.text(), /No operational rules yet/)

  // Onboarding scan suggests a rule with a verified evidence quote.
  await view.click('Learn from my jobs')
  await settle()
  assert.match(view.text(), /Ask before sensitive actions/)
  assert.match(view.text(), /Always ask me before touching billing/)

  // Clicking Open task jumps straight to the source private conversation.
  await view.click('Open job')
  assert.deepEqual(view.opened, ['sess-evidence-1'])

  // Human explicitly enables the suggested rule.
  await view.click('Enable')
  await settle()
  assert.match(view.text(), /Active rules/)
  assert.match(view.text(), /1 of 12 active/)

  // Human revokes it in one click.
  await view.click('Revoke')
  await settle()
  assert.deepEqual(ruleDecisions, [
    { kind: 'autopilotAnswerRule', id: ruleId, revision: 1, decision: 'enable' },
    { kind: 'autopilotAnswerRule', id: ruleId, revision: 2, decision: 'revoke' },
  ])
  assert.match(view.text(), /No operational rules yet/)

  // When memory learning is paused, learning is disabled with a clear notice.
  memoryPaused = true
  await act(() =>
    queryClient.invalidateQueries({ queryKey: bergaKeys.autopilotRules('team1', 'u1') }),
  )
  await settle()
  assert.match(view.text(), /Memory learning is paused/)
  assert.equal(view.button('Learn from my jobs')?.disabled, true)
  await act(() => view.root.unmount())
})

test('a server with diagnostics but no rules capability never receives a rules request', async () => {
  answer = (op) => {
    if (op.kind === 'capabilities') return { ok: true, value: { berga: 1, autopilot: 1 } }
    if (op.kind === 'autopilotProposals') return { ok: true, value: { proposals: [] } }

    return serve(op)
  }
  const view = await render()

  assert.ok(view.button('Check now'))
  assert.equal(view.button('Rules'), undefined)
  await act(() =>
    queryClient.invalidateQueries({ queryKey: bergaKeys.autopilotRules('team1', 'u1') }),
  )
  assert.ok(!calls.some((op) => op.kind === 'autopilotRules'))
  await act(() => view.root.unmount())
})

async function renderRules(
  initial: AutopilotRule[],
  options: { memoryPaused?: boolean; error?: string } = {},
) {
  let rules = initial

  answer = (op) => {
    if (op.kind === 'capabilities')
      return { ok: true, value: { berga: 1, autopilot: 1, autopilotRules: 1 } }
    if (op.kind === 'autopilotProposals') return { ok: true, value: { proposals: [] } }
    if (op.kind === 'autopilotRules')
      return {
        ok: true,
        value: { rules, maxEnabled: 12, memoryPaused: options.memoryPaused ?? false },
      }
    if (op.kind === 'autopilotAnswerRule' || op.kind === 'autopilotSuggestRules') {
      if (options.error) {
        rules = []

        return {
          ok: false,
          status: op.kind === 'autopilotSuggestRules' ? 429 : 409,
          code: options.error,
          message: 'Internal details',
        }
      }
      if (op.kind === 'autopilotAnswerRule') {
        const item = rules.find((rule) => rule.id === op.id)

        assert.ok(item)

        rules = rules.filter((rule) => rule.id !== op.id)

        return {
          ok: true,
          value: {
            ok: true,
            rule: {
              ...item,
              evidence: [],
              revision: op.revision + 1,
              status: op.decision === 'dismiss' ? 'dismissed' : 'revoked',
            },
          },
        }
      }
    }

    return serve(op)
  }
  const view = await render()

  await view.click('Rules')
  await settle()

  return view
}

for (const [error, notice] of [
  [
    'berga_autopilot_rules_limit',
    'You have reached the maximum number of active operational rules.',
  ],
  [
    'berga_autopilot_memory_paused',
    'Memory learning is paused. Resume it before suggesting or enabling rules.',
  ],
  [
    'berga_autopilot_rule_evidence_stale',
    'The evidence for this rule is no longer eligible. Refresh suggestions and try again.',
  ],
  ['berga_autopilot_rules_cooldown', 'Wait a moment before learning new operational rules again.'],
  ['conflict', 'This rule changed elsewhere'],
] as const) {
  test(`rules announce ${error} and refresh without retrying the mutation`, async () => {
    const view = await renderRules([suggestedRule], { error })

    try {
      assert.ok(view.button('Enable'))
      await view.click(error === 'berga_autopilot_rules_cooldown' ? 'Learn from my jobs' : 'Enable')
      await settle()
      assert.equal(calls.filter((op) => op.kind === 'autopilotRules').length, 2)
      assert.equal(
        calls.filter(
          (op) => op.kind === 'autopilotAnswerRule' || op.kind === 'autopilotSuggestRules',
        ).length,
        1,
      )
      assert.equal(view.button('Enable'), undefined)
      assert.ok(view.text().includes(notice), view.text())
      assert.doesNotMatch(view.text(), /Internal details/)
    } finally {
      await act(() => view.root.unmount())
    }
  })
}

test('an active rule without source quotes stays revocable while paused', async () => {
  const view = await renderRules(
    [{ ...suggestedRule, status: 'enabled', revision: 6, evidence: [] }],
    { memoryPaused: true },
  )

  assert.match(view.text(), /1 of 12 active/)
  assert.equal(view.button('Open job'), undefined)
  assert.equal(view.button('Enable'), undefined)
  assert.equal(view.button('Revoke')?.disabled, false)
  await view.click('Revoke')
  await settle()
  assert.deepEqual(
    calls.filter((op) => op.kind === 'autopilotAnswerRule'),
    [{ kind: 'autopilotAnswerRule', id: suggestedRule.id, revision: 6, decision: 'revoke' }],
  )
  assert.match(view.text(), /Operational rule revoked\./)
  assert.equal(view.button('Revoke'), undefined)
  await act(() => view.root.unmount())
})

test('dismiss removes the suggestion, confirms the decision and never enables it', async () => {
  const view = await renderRules([suggestedRule])

  await view.click('Dismiss')
  await settle()
  assert.deepEqual(
    calls.filter((op) => op.kind === 'autopilotAnswerRule'),
    [{ kind: 'autopilotAnswerRule', id: suggestedRule.id, revision: 1, decision: 'dismiss' }],
  )
  assert.equal(view.button('Enable'), undefined)
  assert.doesNotMatch(
    view.text(),
    /Ask before sensitive actions|Always ask me before touching billing/,
  )
  assert.match(view.text(), /Operational rule dismissed\./)
  assert.match(view.text(), /No operational rules yet/)
  await act(() => view.root.unmount())
})

test('Open task buttons distinguish multiple quotes even across rules with identical titles', async () => {
  const makeEvidence = (ids: string[]) =>
    ids.map((sessionId) => ({ ...suggestedRule.evidence[0], sessionId }))
  const view = await renderRules([
    { ...suggestedRule, evidence: makeEvidence(['one', 'two']) },
    {
      ...suggestedRule,
      id: 'ab'.repeat(32),
      instruction: 'Reserve releases for the owner.',
      evidence: makeEvidence(['three', 'four']),
    },
    {
      ...suggestedRule,
      id: 'ef'.repeat(32),
      status: 'enabled',
      evidence: makeEvidence(['five', 'six']),
    },
  ])
  const labels = [...view.container.querySelectorAll('button')]
    .filter((node) => node.textContent?.trim() === 'Open job')
    .map((node) => node.getAttribute('aria-label') ?? '')

  assert.equal(labels.length, 6)
  assert.equal(new Set(labels).size, 6)
  for (const label of labels) {
    assert.ok(label.includes(suggestedRule.title))
    await view.click(label)
  }
  assert.deepEqual(view.opened, ['one', 'two', 'three', 'four', 'five', 'six'])
  await act(() => view.root.unmount())
})

test('a step outcome shows its label, plain-text details and a held reply notice', async () => {
  const requestWithOutcome = {
    ...tower.requests[0]!,
    steps: [
      {
        sessionId: 'step-1',
        botId: 'inbox',
        title: 'Conferir contrato',
        status: 'blocked',
        held: true,
        outcome: {
          kind: 'incomplete',
          summary: 'Faltou a página 2.',
          evidence: 'Conferiu <b>página 1</b>\nSegunda linha.',
          remaining: 'Pedir a página 2.',
          at: '2026-12-19T12:00:00Z',
        },
      },
      {
        sessionId: 'step-blocked',
        botId: 'inbox',
        title: 'Publicar resumo',
        status: 'blocked',
        outcome: {
          kind: 'blocked',
          summary: 'Sem permissão.',
          evidence: 'Tentou publicar.',
          remaining: 'Dar permissão.',
          at: '2026-12-19T12:02:00Z',
        },
      },
      {
        sessionId: 'step-handoff',
        botId: 'inbox',
        title: 'Aprovar agenda',
        status: 'blocked',
        outcome: {
          kind: 'handoff_needed',
          summary: 'Precisa da diretoria.',
          evidence: 'Consultou a agenda.',
          remaining: 'Repassar.',
          at: '2026-12-19T12:03:00Z',
        },
      },
      {
        botId: 'agenda',
        title: 'Conferir valores',
        status: 'done',
        reviewer: { requestedModel: 'reviewer-b', confirmedModel: 'reviewer-b' },
        outcome: {
          kind: 'done',
          summary: 'Os valores conferem.',
          evidence: 'Conferiu os itens 1 a 4.',
          remaining: '',
          at: '2026-12-19T12:01:00Z',
        },
      },
      {
        botId: 'agenda',
        title: 'Separar horários',
        status: 'ready',
        reviewer: { requestedModel: 'reviewer-a', confirmedModel: null },
        reasonCode: 'missing_outcome',
      },
    ],
  }

  answer = (op) =>
    op.kind === 'tower'
      ? { ok: true, value: { ...tower, requests: [requestWithOutcome] } }
      : serve(op)
  const view = await render()

  await view.click('Contrato da Aurora')
  const details = view.container.querySelector('details')
  const summary = details?.querySelector('summary')

  assert.ok(details && summary, 'outcome details summary')
  assert.equal(details.open, false)
  assert.equal(summary.getAttribute('aria-label'), 'Outcome details')
  assert.match(view.text(), /Faltou a página 2/)
  assert.match(view.text(), /View details/)
  await act(async () => (summary as HTMLElement).click())
  assert.equal(details.open, true)
  assert.match(view.text(), /Incomplete/)
  assert.match(
    view.text(),
    /A newer reply arrived after the outcome. Open the conversation to review it\./,
  )
  assert.match(view.text(), /Evidence/)
  assert.match(view.text(), /Next steps/)
  assert.match(view.text(), /Faltou a página 2/)
  assert.match(view.text(), /Conferiu <b>página 1<\/b>/)
  assert.match(view.text(), /Pedir a página 2/)
  assert.equal(view.container.querySelector('details b'), null)
  assert.ok(view.container.querySelector('p.whitespace-pre-wrap'))
  assert.match(view.text(), /Ready for review/)
  assert.match(view.text(), /It finished without evidence\./)
  assert.match(view.text(), /Incomplete · Agent Inbox/)
  assert.match(view.text(), /Requested reviewer reviewer-a/)
  assert.match(view.text(), /Reviewer not confirmed/)
  assert.match(view.text(), /Confirmed reviewer reviewer-b/)

  const icon = (label: string) => {
    const node = view.container.querySelector(`svg[aria-label="${label}"]`)

    assert.ok(node, `icon for ${label}`)

    return node.getAttribute('class') ?? ''
  }

  assert.match(icon('Incomplete'), /lucide-contrast/)
  assert.match(icon('Incomplete'), /text-status-warning/)
  assert.match(icon('Blocked'), /lucide-triangle-alert/)
  assert.match(icon('Blocked'), /text-status-danger/)
  assert.match(icon('Needs handoff'), /lucide-forward/)
  assert.match(icon('Needs handoff'), /text-status-attention/)
  assert.match(icon('Completed'), /lucide-circle-check/)
  assert.match(icon('Completed'), /text-status-success/)
  assert.match(icon('Ready for review'), /lucide-clock-3/)
  assert.match(icon('Ready for review'), /text-status-warning/)
  assert.equal(view.container.querySelector('svg.lucide-octagon-alert'), null)

  const stepWord = (label: string) =>
    [...view.container.querySelectorAll('section[aria-labelledby="berga-detail-steps"] ol span')]
      .filter((node) => node.textContent === label)
      .map((node) => node.getAttribute('class') ?? '')
      .find((className) => className.includes('font-medium'))

  assert.match(stepWord('Incomplete') ?? '', /text-status-warning/)
  assert.match(stepWord('Blocked') ?? '', /text-status-danger/)
  assert.match(stepWord('Needs handoff') ?? '', /text-status-attention/)
  assert.match(stepWord('Completed') ?? '', /text-status-success/)
  assert.match(stepWord('Ready for review') ?? '', /text-status-warning/)
  await act(() => view.root.unmount())
})

test('a failed request paused by outcomes shows needs you in the list and header, not failed', async () => {
  const outcome = {
    summary: 'Resumo',
    evidence: 'Evidência',
    remaining: '',
    at: '2026-12-19T12:00:00Z',
  }
  const paused = {
    ...tower.requests[0]!,
    status: 'failed',
    steps: [
      {
        sessionId: 'p-1',
        botId: 'inbox',
        title: 'Incompleta',
        status: 'blocked',
        outcome: { ...outcome, kind: 'incomplete' as const },
      },
      { botId: 'inbox', title: 'Aguardando', status: 'ready', reasonCode: 'missing_outcome' },
      {
        sessionId: 'p-2',
        botId: 'inbox',
        title: 'Concluída',
        status: 'done',
        outcome: { ...outcome, kind: 'done' as const },
      },
    ],
  }

  answer = (op) =>
    op.kind === 'tower' ? { ok: true, value: { ...tower, requests: [paused] } } : serve(op)
  const view = await render()

  const row = () =>
    [...view.container.querySelectorAll<HTMLElement>('[data-tower-row]')].find((node) =>
      node.textContent?.includes('Contrato da Aurora'),
    )

  assert.doesNotMatch(view.text(), /Needs you ·/)
  assert.doesNotMatch(view.text(), /Failed/)
  assert.equal(
    view.container.querySelector('h1')?.nextElementSibling?.textContent,
    '2 waiting for you · 1 blocked',
  )
  assert.match(row()?.textContent ?? '', /1 of 3 steps/)
  assert.match(row()?.textContent ?? '', /Needs you/)
  await view.click('Contrato da Aurora')
  const meta = view.container.querySelector<HTMLElement>('[data-tower-detail-meta]')
  const badge = meta?.querySelector('span')
  const metaText = meta?.textContent ?? ''

  assert.equal(badge?.textContent?.trim(), 'Needs you')
  assert.doesNotMatch(metaText, /Needs you ·/)
  assert.match(metaText, /1 of 3 completed · 2 wait for you · Created at /)
  assert.match(row()?.textContent ?? '', /Needs you/)
  assert.doesNotMatch(row()?.textContent ?? '', /1 of 3 steps/)
  await act(() => view.root.unmount())
  queryClient.clear()

  const realFailure = {
    ...paused,
    steps: [...paused.steps, { botId: 'inbox', title: 'Falhou', status: 'failed' }],
  }

  answer = (op) =>
    op.kind === 'tower' ? { ok: true, value: { ...tower, requests: [realFailure] } } : serve(op)
  const failedView = await render()

  assert.match(failedView.text(), /Failed/)
  assert.doesNotMatch(failedView.text(), /Needs you ·/)
  await failedView.click('Contrato da Aurora')
  const failedMeta = failedView.container.querySelector<HTMLElement>('[data-tower-detail-meta]')
  const failedMetaText = failedMeta?.textContent ?? ''

  assert.match(failedMetaText, /Failed/)
  assert.doesNotMatch(failedMetaText, /Needs you/)
  assert.match(failedMetaText, /1 of 4 completed · 2 wait for you · Created at /)
  await act(() => failedView.root.unmount())
})

test('the history opens from the Tower and leads back to the conversation', async () => {
  answer = (op) => {
    if (op.kind === 'capabilities') return { ok: true, value: { berga: 1, history: 1 } }
    if (op.kind === 'history')
      return {
        ok: true,
        value: {
          entries: [
            {
              id: 'delegation:req-1:0',
              at: new Date().toISOString(),
              kind: 'delegation',
              botId: 'inbox',
              botName: 'Inbox',
              title: 'Separar horários da reunião',
              outcome: 'done',
              sessionId: 'step-9',
            },
          ],
          nextCursor: null,
          unavailable: [],
          bots: [{ botId: 'inbox', name: 'Inbox' }],
          retentionDays: { reply: 90, plugin: 7 },
        },
      }

    return serve(op)
  }
  const view = await render()

  assert.equal(calls.filter((op) => op.kind === 'history').length, 0, 'nothing read yet')
  await view.click('History')
  assert.match(dom.document.body.textContent ?? '', /Separar horários da reunião/)
  await view.click('Open conversation')
  assert.deepEqual(view.opened, ['step-9'])
  await act(() => view.root.unmount())
})
