import assert from 'node:assert/strict'

import { onlineManager } from '@tanstack/react-query'
import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { MailOp } from '../../../shared/mexerica/mail-contract'
import type { FollowUpCard, FollowUpIntent } from '../../../shared/mexerica/mail-follow-ups'
import type { AnyProjectOperation } from '../../../shared/mexerica/project-folders'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
dom.document.documentElement.dir = 'rtl'
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const scope = { teamId: 'team', userId: 'me' }
const asks: MailOp[] = []
let items: FollowUpCard[] = []
let supported = false
let managed = false
let ownReplyDecisionLinks = false
let followUpStock = false
let holdRetry: Promise<void> | undefined
let emailNotices = true
let failList = false
let failDetail = false
let detailSource: typeof source

beforeEach(() => {
  supported = true
  managed = false
  ownReplyDecisionLinks = false
  followUpStock = false
  emailNotices = true
  failList = false
  failDetail = false
  items = []
  detailSource = source
})

const source = {
  id: 'b',
  accountId: 'a',
  from: [{ address: 'me@example.org', name: '' }],
  to: [{ address: 'ana@example.org', name: 'Ana' }],
  cc: [],
  subject: 'Proposta 42',
  html: null,
  text: 'Fictitious source.',
  blockedImages: 0,
}
const projectId = '11111111-1111-4111-8111-111111111111'
const decisionId = '22222222-2222-4222-8222-222222222222'

Object.assign(dom, {
  api: {
    mexericaMail: async (user: string, team: string, op: MailOp) => {
      assert.equal(user, scope.userId)
      assert.equal(team, scope.teamId)
      asks.push(op)
      if (op.kind === 'state')
        return {
          active: true,
          mail: {
            version: 1,
            providers: ['gmail'],
            followUps: supported,
            managedFollowUps: managed,
            ...(ownReplyDecisionLinks ? { ownReplyDecisionLinks: true } : {}),
            ...(followUpStock ? { followUpStock: true } : {}),
          },
        }
      if (op.kind === 'message') return { message: source }
      assert.equal(op.kind, 'followUps')
      const body = op.body

      if (body.action === 'list') {
        if (failList) throw new Error('Read lost')

        return { items, emailNotices }
      }
      if (body.action === 'detail') {
        if (failDetail) throw new Error('Read lost')

        return { ok: true, current: true, source: detailSource, state: 'pending' }
      }
      if (body.action === 'stockSource')
        return { ok: true, stockRecord: { revision: 5, observedAt: date, available: 0 } }
      if (body.action === 'retry') {
        await holdRetry
        items = items.map((item) =>
          item.version === body.version ? { ...item, state: 'pending' } : item,
        )
      }
      if (body.action === 'snooze')
        items = items.map((item) =>
          item.version === body.version
            ? { ...item, state: 'scheduled', version: 'snoozed', nextAt: body.until }
            : item,
        )
      if (body.action === 'dismiss') items = items.filter((item) => item.version !== body.version)

      return { ok: true }
    },
    mexericaProjects: async (_team: string, op: AnyProjectOperation) => {
      const results = {
        capabilities: { projects: 1, projectDecisions: 1 },
        list: {
          projects: [
            {
              id: projectId,
              name: 'Campaign',
              folder: 'Mexerica/campaign',
              repos: [],
              revision: 1,
            },
          ],
        },
        decisions: {
          items: [{ id: decisionId, current: { text: 'Campaign delivery', version: 2 } }],
        },
      }

      if (op.kind === 'capabilities' || op.kind === 'list' || op.kind === 'decisions')
        return { ok: true, value: results[op.kind] }
      throw new Error('Unexpected project request')
    },
  },
})
const { createRoot } = await import('react-dom/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { queryClient } = await import('../../lib/query/client')
const { FollowUps } = await import('./FollowUps')
const person = {
  id: scope.userId,
  name: 'Test account',
  email: source.from[0]!.address,
  username: 'me',
}
const date = '2030-01-20T17:00:00Z'
const held: FollowUpCard = {
  accountId: 'a',
  messageId: 'b',
  address: 'me@example.org',
  mode: 'approval',
  reference: '42',
  state: 'pending',
  dueAt: date,
  timeZone: 'UTC',
  nextAt: date,
  version: 'v1',
  peer: 'ana@example.org',
  excerpt: 'Review me',
}
const settle = async () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })

async function mount(compact = false, sessionId?: string, offer?: FollowUpIntent) {
  queryClient.clear()
  asks.length = 0
  const node = document.createElement('div')

  document.body.append(node)
  const root = createRoot(node)

  await act(async () =>
    root.render(
      createElement(
        CurrentUserContext.Provider,
        { value: person },
        createElement(FollowUps, { scope, compact, sessionId, offer }),
      ),
    ),
  )
  await settle()
  await settle()

  return {
    node,
    close: async () => {
      await act(async () => root.unmount())
      node.remove()
      queryClient.clear()
    },
  }
}

test('an older server never receives a follow-up request', async () => {
  supported = false
  const view = await mount()

  try {
    assert.equal(view.node.innerHTML, '')
    assert.deepEqual(
      asks.map((op) => op.kind),
      ['state'],
    )
  } finally {
    await view.close()
  }
})

test('the own reply form links a decision only when its server supports the link', async () => {
  const { followUpRequest } = await import('../../../shared/mexerica/mail-follow-ups')
  const { Schedule } = await import('./FollowUpSchedule')
  const choose = async (label: string, option: string) => {
    const trigger = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)

    assert.ok(trigger)
    await act(async () => trigger.click())
    const selected = Array.from(document.querySelectorAll<HTMLElement>('[role=option]')).find(
      (item) => item.textContent === option,
    )

    assert.ok(selected)
    await act(async () => selected.click())
    await settle()
  }

  for (const supported of [false, true]) {
    ownReplyDecisionLinks = supported
    managed = true
    queryClient.clear()
    asks.length = 0
    const node = document.createElement('div')

    document.body.append(node)
    const root = createRoot(node)

    try {
      await act(async () =>
        root.render(
          createElement(
            CurrentUserContext.Provider,
            { value: person },
            createElement(Schedule, {
              scope,
              message: {
                ...source,
                from: source.to,
                to: source.from,
                read: true,
                answered: false,
                date,
                starred: false,
                hasAttachments: false,
                attachments: [],
                truncated: false,
                replyTo: [],
              },
              address: person.email,
              peer: source.to[0]!.address,
              mine: true,
              managed: true,
              intent: {
                action: 'prepare',
                mode: 'mine',
                localTime: '2030-01-20T17:00',
                timeZone: 'UTC',
              },
              close: () => {},
            }),
          ),
        ),
      )
      await settle()
      assert.equal(Boolean(document.querySelector('button[aria-label="Project"]')), supported)
      if (supported) {
        await choose('Project', 'Campaign')
        await choose('Decision', 'Campaign delivery')
      }
      const consent = document.querySelector<HTMLInputElement>('input[type=checkbox]')

      assert.ok(consent)
      await act(async () => consent.click())
      const confirm = Array.from(document.querySelectorAll('button')).find(
        (button) => button.textContent === 'Confirm',
      )

      assert.ok(confirm && !confirm.disabled)
      await act(async () => confirm.click())
      const saves = asks.filter((op) => op.kind === 'followUps' && op.body.action === 'save')

      assert.equal(saves.length, 1)
      const request = saves[0]

      assert.ok(request?.kind === 'followUps')
      const body = followUpRequest(request.body)

      assert.ok(body.action === 'save')
      assert.equal(body.mode, 'mine')
      assert.equal(body.dueAt, new Date(date).toISOString())
      assert.deepEqual(
        body.decisionLink,
        supported ? { projectId, decisionId, version: 2 } : undefined,
      )
    } finally {
      await act(async () => root.unmount())
      node.remove()
      queryClient.clear()
    }
  }
})

test('opening a reminder clears a project link revoked after the list loaded', async () => {
  managed = true
  ownReplyDecisionLinks = true
  detailSource = { ...source, from: source.to, to: source.from }
  items = [
    {
      ...held,
      mode: 'mine',
      reference: undefined,
      linkedDecision: { projectId, decisionId, version: 2 },
      decisionNeedsReview: true,
    },
  ]
  const view = await mount()

  try {
    assert.match(view.node.textContent ?? '', /Check deadline/)
    const opener = view.node.querySelector<HTMLButtonElement>('button[aria-haspopup=dialog]')

    assert.ok(opener)
    await act(async () => opener.click())
    await settle()
    const dialog = document.querySelector('[role=dialog]')
    const edit = Array.from(dialog?.querySelectorAll('button') ?? []).find(
      (button) => button.textContent === 'Edit',
    )

    assert.match(dialog?.textContent ?? '', /Fictitious source/)
    assert.doesNotMatch(view.node.textContent ?? '', /Check deadline/)
    assert.ok(edit)
    await act(async () => edit.click())
    await settle()
    const project = document.querySelector('button[aria-label="Project"]')

    assert.equal(project?.textContent, 'None')
    assert.equal(document.querySelector('button[aria-label="Decision"]'), null)
  } finally {
    await view.close()
  }
})

test('editing a private stock record submits only the exact source, version and available quantity', async () => {
  managed = true
  followUpStock = true
  detailSource = { ...source, from: source.to, to: source.from }
  const sourceId = '11111111-2222-4000-8000-111111111111'

  items = [
    {
      ...held,
      mode: 'mine',
      reference: undefined,
      stockCondition: { sourceId, item: 'SHOE', variant: 'azul 38', minimum: 2, expiresAt: date },
    },
  ]
  const view = await mount()
  const find = (text: string) =>
    Array.from(document.querySelectorAll('button')).find((button) => button.textContent === text)

  try {
    assert.equal(
      asks.some((op) => op.kind === 'followUps' && op.body.action === 'stockSource'),
      false,
    )
    const opener = view.node.querySelector<HTMLButtonElement>('button[aria-haspopup=dialog]')

    assert.ok(opener)
    await act(async () => opener.click())
    await settle()
    await act(async () => find('Edit')?.click())
    await settle()
    const record = find('Record stock')

    assert.ok(record)
    assert.ok(document.querySelector<HTMLInputElement>('input[value="azul 38"]'))
    await act(async () => record.click())
    await settle()
    const label = [...document.querySelectorAll('label')].find(
      (element) => element.textContent === 'Available after reservations',
    )
    const input = label?.querySelector('input')

    assert.ok(input)
    assert.equal(find('Save')?.disabled, true)
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        '2',
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    assert.equal(find('Save')?.disabled, false)
    await act(async () => find('Save')?.click())
    await settle()
    const stockOps = asks.filter(
      (op) => op.kind === 'followUps' && ['stockSource', 'recordStock'].includes(op.body.action),
    )

    assert.deepEqual(stockOps, [
      {
        kind: 'followUps',
        body: { action: 'stockSource', sourceId, accountId: 'a', messageId: 'b', version: 'v1' },
      },
      {
        kind: 'followUps',
        body: {
          action: 'recordStock',
          sourceId,
          accountId: 'a',
          messageId: 'b',
          version: 'v1',
          revision: 5,
          available: 2,
        },
      },
    ])
  } finally {
    await view.close()
  }
})

test('private RTL card offers an editable draft only for verified outstanding replies, then dismisses once', async () => {
  supported = true
  managed = true
  items = [
    held,
    {
      ...held,
      state: 'unavailable',
      version: 'v2',
      messageId: 'c',
      excerpt: undefined,
      peer: undefined,
    },
    {
      ...held,
      state: 'pending',
      mode: 'mine',
      version: 'v3',
      messageId: 'd',
      reference: undefined,
    },
  ]
  const view = await mount()

  try {
    const text = view.node.textContent

    assert.ok(text && !text.includes('Review me'))
    assert.ok(text.includes('Could not check'))
    assert.ok(text.includes('Your reply'))
    assert.equal(view.node.querySelectorAll('textarea').length, 0)
    const opener = view.node.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')

    assert.ok(opener)
    await act(async () => opener.click())
    await settle()
    assert.ok(document.querySelector('textarea')?.value.includes('#42'))
    assert.match(document.querySelector('[role=dialog]')?.textContent ?? '', /Fictitious source/)
    await act(async () =>
      document.querySelector<HTMLButtonElement>('[aria-label="Close"]')?.click(),
    )
    await settle()
    const more = view.node.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')

    assert.ok(more)
    await act(async () => {
      more.focus()
      more.click()
    })
    const dismiss = menuItem('Dismiss')

    assert.ok(dismiss)
    await act(async () => dismiss.click())
    await settle()
    assert.equal(view.node.querySelectorAll('textarea').length, 0)
    assert.equal(document.activeElement, view.node.querySelector('button[aria-haspopup="menu"]'))
    assert.equal(
      asks.filter((op) => op.kind === 'followUps' && op.body.action === 'dismiss').length,
      1,
    )
  } finally {
    await view.close()
  }
})

test('companion chat has one generic entry and hides future, private details', async () => {
  supported = true
  items = [held, { ...held, messageId: 'next', state: 'scheduled', version: 'next' }]
  const view = await mount(true)

  try {
    assert.equal(view.node.querySelectorAll('button').length, 1)
    assert.match(view.node.textContent ?? '', /Attention\s*·\s*1/)
    assert.ok(!view.node.textContent?.includes(held.address))
    assert.equal(view.node.querySelector('[aria-haspopup=dialog]')?.tagName, 'BUTTON')
    assert.ok(!view.node.textContent?.includes('ana@example.org'))
    assert.ok(!view.node.textContent?.includes('Review me'))
    assert.doesNotMatch(view.node.textContent ?? '', /Waiting for approval|#42|UTC|17:00/)
  } finally {
    await view.close()
  }
})

test('a successful owner offer opens a form, and a local command never contacts the chat', async () => {
  const { followUpOffer, useFollowUpCommands } = await import('./follow-up-intent')
  const offer = followUpOffer({
    id: 'turn',
    role: 'assistant',
    parts: [
      {
        type: 'tool',
        state: 'output-available',
        toolCallId: 'offer',
        toolName: 'mcp__nuphos-tools__berga_email_follow_up',
        input: { action: 'prepare', mode: 'approval', reference: '42' },
        output: { structuredContent: { status: 'confirmation_required' } },
      },
    ],
  })

  assert.deepEqual(offer, { action: 'prepare', mode: 'approval', reference: '42' })
  supported = true

  let command: ReturnType<typeof useFollowUpCommands> | undefined

  function ComposerFixture() {
    command = useFollowUpCommands(scope, 'owner-chat')

    return createElement(FollowUps, { scope, compact: true, sessionId: 'owner-chat', offer })
  }
  const node = document.createElement('div')
  const root = createRoot(node)

  document.body.append(node)
  await act(async () => root.render(createElement(ComposerFixture)))
  await settle()
  try {
    assert.match(node.textContent ?? '', /Review email follow-up/)
    const submit = command!

    await act(async () => {
      assert.equal(submit('/compromissos next week', 0), false)
      assert.equal(submit('/compromissos', 1), false)
      assert.equal(submit('/compromissos', 0), true)
    })
    assert.match(document.querySelector('[role=dialog]')?.textContent ?? '', /Email commitments/)
    assert.equal(
      asks.some((op) => op.kind === 'followUps' && op.body.action === 'save'),
      false,
    )
  } finally {
    await act(async () => root.unmount())
    node.remove()
    queryClient.clear()
  }
})

test('a server with the earlier pilot can still open the list and source without new actions', async () => {
  supported = true
  managed = false
  items = [held]
  const view = await mount(false)

  try {
    const open = view.node.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')

    assert.ok(open)
    await act(async () => open.click())
    await settle()
    assert.match(document.querySelector('[role=dialog]')?.textContent ?? '', /Fictitious source/)
    assert.ok(asks.some((request) => request.kind === 'message'))
    assert.ok(
      !asks.some((request) => request.kind === 'followUps' && request.body.action === 'detail'),
    )
  } finally {
    await view.close()
  }
})

test('a card abbreviates dates and keeps the exact deadline, next check and zone available', async () => {
  supported = true
  const scheduled = {
    ...held,
    state: 'scheduled',
    timeZone: 'America/Argentina/Buenos_Aires',
    nextAt: date,
    checkedAt: '2030-01-20T16:15:00Z',
  } as const

  items = [scheduled, { ...held, messageId: 'paused', version: 'paused', state: 'paused' }]
  const view = await mount()

  try {
    const [card, paused] = view.node.querySelectorAll('li')

    assert.ok(card && paused)
    assert.doesNotMatch(card.textContent ?? '', /America\/Argentina\/Buenos_Aires/)
    assert.equal(card.querySelectorAll('time').length, 1)
    assert.equal(
      paused.querySelector('button[aria-haspopup=dialog]')?.hasAttribute('disabled'),
      true,
    )
    assert.doesNotMatch(paused.textContent ?? '', /Snooze/)
    const trigger = card.querySelector<HTMLButtonElement>('button[aria-expanded]')

    assert.ok(trigger)
    assert.equal(trigger.getAttribute('aria-expanded'), 'false')
    await act(async () => trigger.click())
    assert.equal(trigger.getAttribute('aria-expanded'), 'true')
    const panel = card.querySelector(`[id="${trigger.getAttribute('aria-controls')}"]`)

    assert.ok(panel)
    assert.match(panel.textContent ?? '', /America\/Argentina\/Buenos Aires/)
    assert.deepEqual(
      [...panel.querySelectorAll('dt')].map((term) => term.textContent),
      ['Deadline', 'Next check', 'Checked', 'Time zone'],
    )
    assert.deepEqual(
      [...panel.querySelectorAll('time')].map((time) => time.dateTime),
      [date, date, scheduled.checkedAt],
    )
    assert.equal(
      asks.some((op) => op.kind === 'followUps' && op.body.action !== 'list'),
      false,
    )
  } finally {
    await view.close()
  }
})

test('retry stays in the failing card and locks its actions only while the request runs', async () => {
  supported = true
  managed = true
  items = [
    { ...held, state: 'unavailable' },
    { ...held, messageId: 'review', state: 'review', version: 'review' },
  ]
  const request = Promise.withResolvers<undefined>()

  holdRetry = request.promise
  const view = await mount()

  try {
    const [card, other] = view.node.querySelectorAll('li')

    assert.ok(card && other)
    const retry = Array.from(card.querySelectorAll('button')).find(
      (button) => button.textContent === 'Retry',
    )
    const open = card.querySelector<HTMLButtonElement>('button[aria-haspopup=dialog]')

    assert.ok(retry && open)
    await act(async () => {
      retry.focus()
      retry.click()
    })
    assert.equal(retry.getAttribute('aria-disabled'), 'true')
    assert.equal(open.disabled, true)
    assert.equal(card.querySelector('[aria-busy=true]')?.contains(retry), true)
    assert.equal(card.querySelector('button[aria-haspopup="menu"]')?.hasAttribute('disabled'), true)
    await act(async () => retry.click())
    assert.equal(
      other.querySelector('button[aria-haspopup=dialog]')?.hasAttribute('disabled'),
      false,
    )
    request.resolve(undefined)
    await settle()
    assert.equal(open.disabled, false)
    assert.equal(
      asks.filter((op) => op.kind === 'followUps' && op.body.action === 'retry').length,
      1,
    )
  } finally {
    request.resolve(undefined)
    holdRetry = undefined
    await view.close()
  }
})

function menuItem(label: string) {
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent === label,
  )
}

test('the title shows a shared account once in the Tower and in the open list', async () => {
  items = [held, { ...held, messageId: 'next', version: 'next' }]
  const tower = await mount()

  try {
    assert.equal(tower.node.querySelector('header p bdi')?.textContent, held.address)
    assert.doesNotMatch(tower.node.querySelector('ul')?.textContent ?? '', /me@example.org/)
  } finally {
    await tower.close()
  }

  const chat = await mount(true)

  try {
    assert.doesNotMatch(chat.node.textContent ?? '', /me@example.org/)
    await act(async () => chat.node.querySelector('button')?.click())
    const modal = document.querySelector('[role=dialog]')

    assert.ok(modal)
    assert.equal(modal.textContent?.split(held.address).length, 2)
    assert.doesNotMatch(modal.querySelector('ul')?.textContent ?? '', /me@example.org/)
  } finally {
    await chat.close()
  }
})

test('different connected accounts identify each row, even if their address matches', async () => {
  items = [
    held,
    { ...held, accountId: 'other', version: 'other' },
    { ...held, address: 'team@example.org', messageId: 'third', version: 'third' },
  ]
  const tower = await mount()

  try {
    assert.doesNotMatch(tower.node.querySelector('header')?.textContent ?? '', /example.org/)
    const rows = [...tower.node.querySelectorAll('li')]

    assert.match(rows[0]?.textContent ?? '', /me@example.org/)
    assert.match(rows[1]?.textContent ?? '', /me@example.org/)
    assert.match(rows[2]?.textContent ?? '', /team@example.org/)
  } finally {
    await tower.close()
  }
})

test('off and failed lists never show account, count or reminder details', async () => {
  items = [held]
  emailNotices = false
  const off = await mount()

  try {
    assert.doesNotMatch(off.node.textContent ?? '', /example.org|Attention|#42/)
    assert.match(off.node.textContent ?? '', /Turn on Email/)
  } finally {
    await off.close()
  }

  emailNotices = true
  failList = true
  const error = await mount()

  try {
    assert.doesNotMatch(error.node.textContent ?? '', /example.org|Attention|#42/)
    assert.match(error.node.querySelector('[role=alert]')?.textContent ?? '', /Could not load/)
  } finally {
    await error.close()
  }
})

test('the overflow menu snoozes once and keeps the new row and its trigger in place', async () => {
  items = [held]
  const view = await mount()

  try {
    const more = view.node.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')

    assert.ok(more)
    assert.match(more.getAttribute('aria-label') ?? '', /More actions for Waiting for approval #42/)
    assert.equal(more.getAttribute('aria-describedby'), view.node.querySelector('time')?.id)
    await act(async () => {
      more.focus()
      more.click()
    })
    const snooze = menuItem('Snooze · 1 hour')

    assert.ok(snooze)
    await act(async () => {
      snooze.click()
      snooze.click()
    })
    await settle()
    assert.equal(
      asks.filter((op) => op.kind === 'followUps' && op.body.action === 'snooze').length,
      1,
    )
    assert.equal(view.node.querySelector('button[aria-haspopup="menu"]'), more)
    assert.match(view.node.textContent ?? '', /Scheduled/)
    await act(async () => more.click())
    assert.equal(menuItem('Snooze · 1 hour'), undefined)
    assert.ok(menuItem('Dismiss'))
  } finally {
    await view.close()
  }
})

test('the schedule explains background checks and binds consent to the reviewed terms', async () => {
  const { Schedule } = await import('./FollowUpButton')
  const node = document.createElement('div')
  const root = createRoot(node)
  const message = {
    ...source,
    read: true,
    answered: false,
    date,
    starred: false,
    hasAttachments: false,
    attachments: [],
    truncated: false,
    replyTo: [],
  }
  const show = async (
    managed: boolean,
    accountId = source.accountId,
    linkedDecision?: FollowUpCard['linkedDecision'],
  ) => {
    await act(async () =>
      root.render(
        createElement(Schedule, {
          scope,
          address: held.address,
          message: { ...message, accountId },
          current: { ...held, linkedDecision },
          mine: false,
          peer: source.to[0]!.address,
          managed,
          close: () => {},
        }),
      ),
    )
    await settle()
  }
  const button = (label: string) => {
    const match = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((item) => item.textContent === label)

    assert.ok(match, label)

    return match
  }
  const agree = async () => {
    const box = document.querySelector<HTMLElement>('input[type="checkbox"]')

    assert.ok(box)
    await act(async () => box.click())
    assert.equal(button('Confirm').disabled, false)
  }

  document.body.append(node)
  asks.length = 0
  try {
    await show(false)
    assert.match(document.body.textContent ?? '', /Keep the Control tower/)
    assert.doesNotMatch(document.body.textContent ?? '', /app closed/)
    await agree()
    await show(true)
    assert.equal(button('Confirm').disabled, true)
    assert.match(document.body.textContent ?? '', /Next check/)
    assert.match(document.body.textContent ?? '', /app closed.*15 minutes.*Do not disturb/)
    await agree()
    await act(async () => button('Waiting for a response').click())
    assert.equal(button('Confirm').disabled, true)
    await agree()
    const link = { projectId: 'research', decisionId: 'release', version: 1 }

    await show(true, source.accountId, link)
    assert.equal(button('Confirm').disabled, true)
    await agree()
    await show(true, source.accountId, { ...link, version: 2 })
    assert.equal(button('Confirm').disabled, true)
    await agree()
    await show(true, 'other', { ...link, version: 2 })
    assert.equal(button('Confirm').disabled, true)
    assert.equal(asks.length, 0)
    await agree()
    await act(async () => button('Confirm').click())
    assert.equal(asks.length, 1)
    assert.equal(asks[0]?.kind, 'followUps')
    assert.ok(
      asks[0]?.kind === 'followUps' &&
        asks[0].body.action === 'save' &&
        asks[0].body.mode === 'reply' &&
        asks[0].body.localTime &&
        asks[0].body.accountId === 'other',
    )
  } finally {
    await act(async () => root.unmount())
    node.remove()
  }
})

test('a repeated clock hour cannot be authorized until the exact moment is chosen', async () => {
  const { Schedule } = await import('./FollowUpButton')
  const node = document.createElement('div')
  const root = createRoot(node)

  document.body.append(node)
  asks.length = 0
  try {
    await act(async () =>
      root.render(
        createElement(Schedule, {
          scope,
          address: held.address,
          message: {
            ...source,
            read: true,
            answered: false,
            date,
            starred: false,
            hasAttachments: false,
            attachments: [],
            truncated: false,
            replyTo: [],
          },
          current: {
            ...held,
            dueAt: '2099-11-01T05:30:00.000Z',
            timeZone: 'America/New_York',
          },
          mine: false,
          peer: source.to[0]!.address,
          managed: true,
          close: () => {},
        }),
      ),
    )
    await settle()
    const box = document.querySelector<HTMLElement>('input[type="checkbox"]')
    const confirm = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((item) => item.textContent === 'Confirm')

    assert.ok(box)
    assert.ok(confirm)
    assert.ok(document.querySelector('[aria-label="Choose the exact time"]'))
    assert.doesNotMatch(document.body.textContent ?? '', /Next check/)
    await act(async () => box.click())
    assert.equal(confirm.disabled, true)
    assert.equal(asks.length, 0)
  } finally {
    await act(async () => root.unmount())
    node.remove()
  }
})

const restocked: FollowUpCard = {
  ...held,
  mode: 'mine',
  state: 'scheduled',
  reference: undefined,
  stockCondition: {
    sourceId: 'stock',
    item: 'Maré',
    variant: 'Blue 38',
    minimum: 1,
    expiresAt: date,
  },
  stockNotice: {
    enabled: true,
    token: 'token',
    proof: {
      peer: 'ana@example.org',
      episode: 'episode',
      revision: 2,
      available: 1,
      observedAt: date,
    },
  },
}

test('restock is a single private action, distinct from ending a watch', async () => {
  managed = true
  items = [restocked]
  const view = await mount()

  try {
    assert.match(view.node.textContent ?? '', /Back in stock/)
    assert.match(view.node.textContent ?? '', /Blue 38/)
    const dismiss = Array.from(view.node.querySelectorAll('button')).find(
      (b) => b.textContent === 'Dismiss',
    )

    assert.ok(dismiss)
    await act(async () => {
      dismiss.click()
      dismiss.click()
    })
    await settle()
    const decisions = asks.flatMap((a) =>
      a.kind === 'followUps' && a.body.action !== 'list' ? [a.body] : [],
    )

    assert.deepEqual(decisions, [
      {
        action: 'stockNotice',
        choice: 'dismiss',
        messageId: 'b',
        accountId: 'a',
        version: 'v1',
        sourceId: 'stock',
        token: 'token',
        episode: 'episode',
        revision: 2,
      },
    ])
  } finally {
    await view.close()
  }
})

test('a stock suggestion is private until saved once and never sends from the request', async () => {
  managed = true
  followUpStock = true
  detailSource = { ...source, from: source.to, to: source.from }
  items = [
    {
      ...held,
      mode: 'mine',
      state: 'scheduled',
      reference: undefined,
      stockCondition: {
        sourceId: 'stock',
        item: 'Maré',
        variant: 'Blue 38',
        minimum: 1,
        expiresAt: date,
      },
      stockNotice: {
        enabled: true,
        canPrepare: true,
        canSave: true,
        token: 'token',
        proof: {
          peer: 'ana@example.org',
          episode: 'episode',
          revision: 2,
          available: 1,
          observedAt: date,
        },
      },
    },
  ]
  const view = await mount()

  try {
    const find = (text: string) =>
      Array.from(document.querySelectorAll('button')).find((button) => button.textContent === text)
    const open = find('Open request')

    assert.ok(open)
    await act(async () => open.click())
    await settle()
    const area = document.querySelector<HTMLTextAreaElement>('textarea[aria-label=Draft]')

    assert.ok(area)
    assert.match(area.value, /available again/)
    assert.doesNotMatch(area.value, /ana@example|Maré|Blue 38/)
    assert.equal(
      asks.some((a) => a.kind === 'followUps' && a.body.action === 'stockReply'),
      false,
    )
    const save = find('Save draft')

    assert.ok(save)
    await act(async () => {
      save.click()
      save.click()
    })
    await settle()
    assert.equal(
      asks.filter((a) => a.kind === 'followUps' && a.body.action === 'stockReply').length,
      1,
    )
    assert.equal(
      asks.some((a) => a.kind === 'send'),
      false,
    )
  } finally {
    await view.close()
  }
})

test('a read-only Gmail account edits the suggestion locally without a save action', async () => {
  managed = true
  followUpStock = true
  detailSource = { ...source, from: source.to, to: source.from }
  items = [
    {
      ...restocked,
      stockNotice: { ...restocked.stockNotice!, canPrepare: true, canSave: false },
    },
  ]
  const view = await mount()

  try {
    const find = (text: string) =>
      Array.from(document.querySelectorAll('button')).find((button) => button.textContent === text)
    const open = find('Open request')

    assert.ok(open)
    await act(async () => open.click())
    await settle()
    const area = document.querySelector<HTMLTextAreaElement>('textarea[aria-label=Draft]')

    assert.ok(area)
    assert.equal(area.disabled || area.readOnly, false)
    const set = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

    assert.ok(set)
    await act(async () => {
      set.call(area, 'Changed here only.')
      area.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    assert.equal(area.value, 'Changed here only.')
    assert.equal(find('Save draft'), undefined)
    assert.equal(
      asks.some(
        (op) => op.kind === 'send' || (op.kind === 'followUps' && op.body.action === 'stockReply'),
      ),
      false,
    )
  } finally {
    await view.close()
  }
})

test('a failed request check clears the old restock when access was lost', async () => {
  managed = true
  items = [restocked]
  const view = await mount()

  try {
    const open = Array.from(view.node.querySelectorAll('button')).find(
      (button) => button.textContent === 'Open request',
    )

    assert.ok(open)
    failDetail = true
    items = []
    await act(async () => open.click())
    await settle()
    assert.doesNotMatch(view.node.textContent ?? '', /Back in stock|Blue 38/)
    assert.match(view.node.textContent ?? '', /No email follow-ups/)
  } finally {
    await view.close()
  }
})

test('a failed request check hides the restock while the connection is down', async () => {
  managed = true
  items = [restocked]
  const view = await mount()

  try {
    const open = Array.from(view.node.querySelectorAll('button')).find(
      (button) => button.textContent === 'Open request',
    )

    assert.ok(open)
    failDetail = true
    items = []
    await act(async () => {
      onlineManager.setOnline(false)
      open.click()
    })
    await settle()
    assert.doesNotMatch(view.node.textContent ?? '', /Back in stock|Blue 38/)
  } finally {
    await view.close()
    onlineManager.setOnline(true)
  }
})
