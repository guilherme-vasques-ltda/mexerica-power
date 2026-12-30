import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { MailOp } from '../../../shared/mexerica/mail-contract'
import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'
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

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
let saved = true
let calls: BergaOperation[] = []
let extra: Record<string, unknown> = {}
let refuse: BergaResponse | undefined
let email = false
let followUpsAvailable = true
let commitments: FollowUpCard[] = []

const brief = () => ({
  items: [
    {
      id: 's.sig-1.imminent',
      title: 'Reunião em 4 min',
      detail: 'Pauta curta pronta.',
      sessionId: 'chat-1',
      at: '2026-12-11T10:00:00Z',
      urgent: true,
      held: false,
      source: 'calendar',
      kind: 'meeting',
      verified: ['Lembrete do gatilho escolhido'],
      unverified: ['Link da reunião'],
    },
    {
      id: 'digest.2026-12-11',
      title: 'Resumo do dia',
      detail: '2 tarefas prontas.',
      at: '2026-12-11T09:00:00Z',
      urgent: false,
      held: true,
      source: 'tasks',
      verified: [],
      unverified: [],
    },
  ],
  preferences: {
    calendar: true,
    email,
    git: false,
    quietStart: 1320,
    quietEnd: 480,
    timeZone: saved ? zone : 'America/Sao_Paulo',
    focus: false,
    digest: true,
  },
  preferencesSaved: saved,
  sources: { calendar: 'watching', email: 'off', git: 'off' },
  quiet: false,
  interrupt: true,
  cadence: { everyDays: 2, ignored: 1 },
  ...extra,
})

Object.assign(dom, {
  api: {
    mexericaMail: async (_user: string, _team: string, op: MailOp) => {
      if (op.kind === 'state') return { active: true, mail: { followUps: followUpsAvailable } }
      assert.equal(op.kind, 'followUps')
      assert.equal(op.body.action, 'list')

      return { items: commitments }
    },
    mexericaBerga: (_team: string, op: BergaOperation): Promise<BergaResponse> => {
      calls.push(op)
      if (refuse && op.kind !== 'brief') return Promise.resolve(refuse)

      return Promise.resolve({ ok: true, value: brief() })
    },
  },
})

const { BriefPanel, UrgentNotices } = await import('./BriefPanel')
const { minuteOptions } = await import('./brief-model')
const { queryClient } = await import('../../lib/query/client')
const { onlineManager } = await import('@tanstack/react-query')
const { createRoot } = await import('react-dom/client')

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })

beforeEach(() => {
  queryClient.clear()
  calls = []
  saved = true
  extra = {}
  refuse = undefined
  email = false
  followUpsAvailable = true
  commitments = []
  dom.document.body.innerHTML = ''
})

async function render(component: typeof BriefPanel) {
  const opened: string[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(component, {
        teamId: 'team1',
        userId: 'u1',
        onOpenSession: (id: string) => opened.push(id),
      }),
    ),
  )
  await settle()
  const find = (name: string) =>
    [...dom.document.querySelectorAll('button')].find(
      (node) => node.textContent?.trim() === name || node.getAttribute('aria-label') === name,
    ) as unknown as HTMLButtonElement | undefined
  const press = async (name: string) => {
    const node = find(name)

    assert.ok(node, `a "${name}" button`)
    await act(async () => node.click())
    await settle()
  }

  return { container, opened, find, press, unmount: () => act(() => root.unmount()) }
}

test('quiet hours are minutes after midnight, every half hour plus the saved one', () => {
  const options = minuteOptions(1325)

  assert.equal(options[0].label, '00:00')
  assert.ok(options.some((option) => option.value === '1320' && option.label === '22:00'))
  assert.ok(options.some((option) => option.value === '1325' && option.label === '22:05'))
  assert.equal(options.length, 49)
})

test('written notice replies ask about the subject and require a distinct confirmation', async () => {
  const id = 's.mail.n1'
  const revision = 'f'.repeat(64)
  const token = '15779a96-1ac8-4f4f-9b0e-a1be2e6df213'

  extra = {
    items: [{ id, title: 'New mail', answers: ['never'], replyRevision: revision }],
  }
  const panel = await render(BriefPanel)
  const text = () => panel.container.textContent ?? ''

  await panel.press('Reply')
  const input = panel.container.querySelector('input')

  assert.equal(dom.document.activeElement, input)
  assert.ok(input)
  extra.noticeReply = { status: 'confirm', token, subject: { kind: 'mail', name: 'Newsletter' } }
  const inputSetter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

  assert.ok(inputSetter)
  await act(() => {
    inputSetter.call(input, "I don't want this")
    input.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  await panel.press('Send reply')
  assert.deepEqual(calls.at(-1), { kind: 'noticeReply', id, revision, text: "I don't want this" })
  assert.match(text(), /Stop showing optional notices about Email · Newsletter/)
  assert.ok(calls.every(({ kind }) => kind !== 'confirmNoticeReply'))
  await panel.press('Cancel')
  assert.deepEqual(calls.at(-1), { kind: 'confirmNoticeReply', id, token, accept: false })
  assert.equal(dom.document.activeElement, panel.find('Reply'))
  await panel.unmount()
})

test('the first notice prepares the agenda and the urgent notice reopens the same draft', async () => {
  const id = 's.638000000000000000000001.agenda.1700000000000.1699999000000.0'
  const [meeting] = brief().items
  const draft = {
    id,
    title: 'Meeting agenda',
    estimate: 'Estimated start: Dec 11, 10:00',
    body: 'Review the decisions',
    revision: 1,
  }

  extra = {
    items: [
      { ...meeting, urgent: false, meetingAgenda: { id, label: 'Prepare agenda', ready: false } },
    ],
    meetingAgendaDraft: draft,
  }
  const panel = await render(BriefPanel)

  assert.equal(dom.document.querySelector('textarea'), null)
  assert.deepEqual(calls, [{ kind: 'brief' }])
  await panel.press('Prepare agenda')
  assert.ok(
    calls.some((op) => op.kind === 'meetingAgenda' && op.intent === 'prepare' && op.id === id),
  )
  assert.equal(dom.document.querySelector('textarea')?.value, draft.body)
  assert.deepEqual(panel.opened, [])
  await panel.unmount()
  queryClient.clear()
  calls = []
  extra = {
    items: [
      {
        ...meeting,
        id: 's.sig-1.imminent',
        urgent: true,
        meetingAgenda: { id, label: 'Open agenda', ready: true },
      },
    ],
    meetingAgendaDraft: draft,
  }
  const urgent = await render(UrgentNotices)

  await urgent.press('Open agenda')
  assert.deepEqual(
    calls.filter((op) => op.kind === 'meetingAgenda'),
    [{ kind: 'meetingAgenda', id, intent: 'open' }],
  )
  assert.equal(dom.document.querySelector('textarea')?.value, draft.body)
  assert.deepEqual(urgent.opened, [])
  await urgent.unmount()
})

test('notices show what was checked, mark it opened and open the conversation', async () => {
  const panel = await render(BriefPanel)
  const text = () => panel.container.textContent ?? ''

  assert.match(text(), /Calendar · Watching/)
  assert.match(text(), /Held by quiet hours/)
  assert.match(text(), /every 2 days/)
  await panel.press('What was checked')
  assert.match(text(), /Not verified/)
  assert.match(text(), /Link da reunião/)
  assert.deepEqual(calls.at(-1), { kind: 'opened', id: 's.sig-1.imminent' })
  await panel.press('Open')
  assert.deepEqual(panel.opened, ['chat-1'])
  await panel.press('Dismiss')
  assert.equal(calls.at(-1)?.kind, 'dismiss')
  await panel.unmount()
})

test('focus is one switch away and settings save with PUT preferences', async () => {
  const panel = await render(BriefPanel)
  const focus = panel.container.querySelector(
    '[role="switch"][aria-label="Focus"]',
  ) as unknown as HTMLButtonElement | null

  assert.ok(focus)
  await act(async () => focus.click())
  await settle()
  assert.deepEqual(calls.at(-1), { kind: 'preferences', preferences: { focus: true } })
  await panel.press('Notice settings')
  assert.match(panel.container.textContent ?? '', /Daily summary/)
  await panel.unmount()
})

test('the first read sends this computer’s time zone once, before anything was saved', async () => {
  saved = false
  const panel = await render(BriefPanel)

  await settle()
  const zones = calls.filter((op) => op.kind === 'preferences')

  if (zone === 'America/Sao_Paulo') assert.equal(zones.length, 0)
  else assert.deepEqual(zones, [{ kind: 'preferences', preferences: { timeZone: zone } }])
  await panel.unmount()
})

test('the urgent band lists only what may interrupt now', async () => {
  const band = await render(UrgentNotices)
  const text = band.container.textContent ?? ''

  assert.match(text, /Needs you now/)
  assert.match(text, /Reunião em 4 min/)
  assert.doesNotMatch(text, /Resumo do dia/)
  await band.unmount()
})

const mail = {
  id: 's.sig-2.n1',
  title: '1 e-mail novo em “Boletins”',
  detail: '',
  at: '2026-12-11T10:00:00Z',
  source: 'email',
  kind: 'mail',
  answers: ['earlier', 'later', 'never'],
}
const digest = { id: 'digest.2026-12-11', title: 'Resumo do dia', at: '2026-12-11T09:00:00Z' }
const rule = { id: 'mail:t1:f1', kind: 'mail', name: 'Boletins', answer: 'never', silenced: 2 }

test('an older server offers no answers and no list', async () => {
  const panel = await render(BriefPanel)

  await panel.press('Notice settings')
  assert.equal(panel.find('Not needed'), undefined)
  assert.doesNotMatch(panel.container.textContent ?? '', /What Berga learned|Kept for/)
  await panel.unmount()
})

test('each notice sends its answer, named as a group for screen readers', async () => {
  extra = { items: [mail], later: [], learned: [] }
  const panel = await render(BriefPanel)
  const group = panel.container.querySelector('[role="group"]')

  assert.equal(group?.getAttribute('aria-label'), 'About notices like this')
  assert.equal(group?.querySelectorAll('button').length, 3)
  assert.equal(
    panel.find('Not needed')?.getAttribute('aria-description'),
    'Twice in a row: Does not show',
  )
  await panel.press('Not needed')
  assert.deepEqual(calls.at(-1), { kind: 'briefAnswer', id: mail.id, answer: 'never' })
  await panel.unmount()
})

test('a refused answer leaves the notice where it was', async () => {
  extra = { items: [mail], later: [], learned: [] }
  refuse = { ok: false, status: 500, message: 'down' }
  const panel = await render(BriefPanel)

  await panel.press('Later')
  assert.match(panel.container.textContent ?? '', /Boletins/)
  assert.equal(panel.find('Later')?.disabled, false)
  // Gone on another device: the panel reads again instead of complaining.
  refuse = { ok: false, status: 404, message: 'gone' }
  await panel.press('Later')
  assert.equal(calls.at(-1)?.kind, 'brief')
  await panel.unmount()
})

test('kept notices open on request, can come sooner, and the summary says which it told', async () => {
  extra = { items: [digest], later: [mail], learned: [] }
  const panel = await render(BriefPanel)

  assert.doesNotMatch(panel.container.textContent ?? '', /Boletins/)
  await panel.press('Kept for the daily summary1')
  assert.match(panel.container.textContent ?? '', /Boletins/)
  assert.equal(panel.find('Later'), undefined)
  await panel.press('Sooner')
  assert.deepEqual(calls.at(-1), { kind: 'briefAnswer', id: mail.id, answer: 'earlier' })
  await panel.press('Dismiss')
  assert.deepEqual(calls.at(-1), { kind: 'dismiss', id: digest.id, told: [mail.id] })
  await panel.unmount()
})

test('the list says what each rule does and undoes it, keeping the keyboard in place', async () => {
  extra = { items: [], later: [], learned: [rule] }
  const panel = await render(BriefPanel)

  await panel.press('Notice settings')
  const text = panel.container.textContent ?? ''

  assert.match(text, /Email · Boletins/)
  assert.match(text, /Does not show · Held back now: 2/)
  await panel.press('Undo: Email · Boletins')
  assert.deepEqual(calls.at(-1), { kind: 'undoBriefRule', id: rule.id })
  assert.equal(dom.document.activeElement?.textContent, 'What Berga learned')
  await panel.unmount()
})

test('a summary about to slow down offers to stay daily, and the settings undo it', async () => {
  const preferences = { ...brief().preferences, keepDaily: false }

  extra = { items: [{ ...digest, keepDaily: true }], preferences }
  const panel = await render(BriefPanel)
  const offers = () =>
    [...panel.container.querySelectorAll('button')].filter(
      (node) => node.textContent?.trim() === 'Keep daily',
    ).length

  assert.equal(offers(), 1)
  extra = {
    items: [digest],
    preferences: { ...preferences, keepDaily: true },
    cadence: { everyDays: 1, ignored: 0 },
  }
  await panel.press('Keep daily')
  assert.deepEqual(calls.at(-1), { kind: 'preferences', preferences: { keepDaily: true } })
  assert.equal(offers(), 0)
  await panel.press('Notice settings')
  await panel.press('Keep daily')
  assert.deepEqual(calls.at(-1), { kind: 'preferences', preferences: { keepDaily: false } })
  await panel.unmount()
})

test('between slower summaries the choice stays beside the pace; an older server has none', async () => {
  extra = { items: [], preferences: { ...brief().preferences, keepDaily: false } }
  let panel = await render(BriefPanel)

  await panel.press('Keep daily')
  assert.deepEqual(calls.at(-1), { kind: 'preferences', preferences: { keepDaily: true } })
  await panel.unmount()
  queryClient.clear()
  extra = {}
  panel = await render(BriefPanel)
  await panel.press('Notice settings')
  assert.match(panel.container.textContent ?? '', /every 2 days/)
  assert.equal(panel.find('Keep daily'), undefined)
  await panel.unmount()
})

test('without a connection an answer fails at once, and a notice opened is told later', async () => {
  const panel = await render(BriefPanel)

  calls = []
  // The app's provider does this: a mounted client hears the connection return.
  queryClient.mount()
  onlineManager.setOnline(false)
  try {
    await panel.press('Open')
    assert.deepEqual(calls, [])
    refuse = { ok: false, status: 0 } as BergaResponse
    await panel.press('Dismiss')
    assert.deepEqual(
      calls.map(({ kind }) => kind),
      ['dismiss'],
    )
    assert.equal(panel.find('Dismiss')?.disabled, false)
    refuse = undefined
  } finally {
    onlineManager.setOnline(true)
  }
  await settle()
  assert.deepEqual(
    calls.map(({ kind }) => kind).filter((kind) => kind !== 'brief'),
    ['dismiss', 'opened'],
  )
  queryClient.unmount()
  await panel.unmount()
})

test('the Tower shows commitments without a conflicting empty notice', async () => {
  email = true
  extra = { items: [] }
  commitments = [
    {
      accountId: 'account',
      address: 'me@example.org',
      messageId: 'message',
      version: 'v1',
      mode: 'reply',
      state: 'scheduled',
      dueAt: '2031-01-01T12:00:00Z',
      nextAt: '2031-01-01T12:00:00Z',
      timeZone: 'UTC',
    },
  ]
  const panel = await render(BriefPanel)

  await settle()
  assert.match(panel.container.textContent ?? '', /Email commitments/)
  assert.match(panel.container.textContent ?? '', /Waiting for a response/)
  assert.doesNotMatch(panel.container.textContent ?? '', /Nothing new for you/)
  await panel.unmount()

  queryClient.clear()
  commitments = []
  const empty = await render(BriefPanel)

  await settle()
  assert.match(empty.container.textContent ?? '', /No email follow-ups/)
  assert.doesNotMatch(empty.container.textContent ?? '', /Nothing new for you/)
  await empty.unmount()

  queryClient.clear()
  followUpsAvailable = false

  const unavailable = await render(BriefPanel)

  await settle()
  assert.match(unavailable.container.textContent ?? '', /Nothing new for you/)
  assert.doesNotMatch(unavailable.container.textContent ?? '', /Email commitments/)
  await unavailable.unmount()
})
