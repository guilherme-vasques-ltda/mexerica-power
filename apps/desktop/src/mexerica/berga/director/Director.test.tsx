import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BergaOperation, BergaResponse } from '../contract'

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

mock.module('../../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'u1' }) }))

let calls: BergaOperation[] = []
let capabilities: Record<string, number> = {}
let revision = 3
let stale = false
let mode = 'learning'
let logEntries: unknown[] = []
let directorLines: unknown[] | undefined = []
let lessonRows: unknown[] = []

const view = () => ({
  revision,
  mode,
  intervalMinutes: 60,
  models: [{ engine: 'codex', model: 'example-model', effort: 'high' }],
  status: { lessons: 0, tokensThisWeek: 0 },
})

const answers: Partial<Record<BergaOperation['kind'], () => unknown>> = {
  capabilities: () => capabilities,
  director: view,
  directorLog: () => ({ entries: logEntries }),
  directorLessons: () => ({ lessons: lessonRows }),
  directorWake: view,
  brief: () => ({
    items: [
      {
        id: 'director.1',
        kind: 'director',
        title: 'Resumo do Diretor',
        urgent: false,
        held: false,
        verified: [],
        unverified: [],
        ...(directorLines ? { director: { lines: directorLines } } : {}),
      },
    ],
    preferences: {},
    preferencesSaved: true,
    sources: {},
    cadence: {},
  }),
}

Object.assign(dom, {
  api: {
    mexericaBerga: (_team: string, op: BergaOperation): Promise<BergaResponse> => {
      calls.push(op)
      if (op.kind === 'directorSetSettings' && stale) {
        revision = 4

        return Promise.resolve({ ok: false, status: 409, message: 'stale', code: 'stale' })
      }
      if (op.kind === 'directorSetSettings') {
        mode = op.settings.mode ?? mode
        revision += 1

        return Promise.resolve({ ok: true, value: view() })
      }

      return Promise.resolve({ ok: true, value: answers[op.kind]?.() ?? {} })
    },
  },
})

const { DirectorEntry } = await import('./DirectorEntry')
const { DirectorBody } = await import('./DirectorWindow')
const { DirectorLessons } = await import('./DirectorLessons')
const { BriefPanel } = await import('../BriefPanel')
const { queryClient } = await import('../../../lib/query/client')
const { createRoot } = await import('react-dom/client')
const { QueryClientProvider } = await import('@tanstack/react-query')

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })

beforeEach(() => {
  queryClient.clear()
  calls = []
  capabilities = {}
  revision = 3
  stale = false
  mode = 'learning'
  logEntries = []
  lessonRows = []
  dom.localStorage.clear()
  directorLines = []
  dom.document.body.innerHTML = ''
})

async function render(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(QueryClientProvider, { client: queryClient }, element)))
  await settle()
  const text = () => dom.document.body.textContent ?? ''
  const press = async (name: string) => {
    const node = [...dom.document.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === name || button.getAttribute('aria-label') === name,
    ) as unknown as HTMLButtonElement | undefined

    assert.ok(node, `a "${name}" button`)
    await act(async () => node.click())
    await settle()
  }

  return { text, press, unmount: () => act(() => root.unmount()) }
}

const opened: string[] = []
const entry = () => createElement(DirectorEntry, { teamId: 't1', onOpenSession: () => undefined })
const body = () =>
  createElement(DirectorBody, {
    teamId: 't1',
    userId: 'u1',
    lessonsSupported: false,
    onOpenSession: (id: string) => opened.push(id),
  })

test('an older server without director: 1 shows no Director button', async () => {
  capabilities = { berga: 1 }
  const shown = await render(entry())

  assert.doesNotMatch(shown.text(), /Director/)
  assert.equal(
    calls.some((op) => op.kind === 'director'),
    false,
  )
  await shown.unmount()
})

test('a server with director: 1 shows the button, which opens the window', async () => {
  capabilities = { berga: 1, director: 1 }
  const shown = await render(entry())

  assert.match(shown.text(), /Director mode/)
  await shown.press('Director mode')
  assert.ok(calls.some((op) => op.kind === 'director'))
  await shown.unmount()
})

test('saving sends the revision it read, and never offers max or ultra', async () => {
  const shown = await render(body())

  assert.doesNotMatch(shown.text(), /\b(max|ultra|high)\b/i)
  await shown.press('Director mode')
  const sent = calls.find((op) => op.kind === 'directorSetSettings')

  assert.ok(sent && sent.kind === 'directorSetSettings')
  assert.equal(sent.settings.revision, 3)
  assert.equal(sent.settings.mode, 'off')
  await shown.unmount()
})

test('a save another window beat reads the settings again', async () => {
  stale = true
  const shown = await render(body())
  const reads = () => calls.filter((op) => op.kind === 'director').length
  const before = reads()

  await shown.press('Director mode')
  assert.ok(reads() > before, 'the view is read again after a 409')
  stale = false
  await shown.press('Director mode')
  const saves = calls.filter((op) => op.kind === 'directorSetSettings')

  assert.equal(saves.at(-1)?.kind === 'directorSetSettings' && saves.at(-1)?.settings.revision, 4)
  await shown.unmount()
})

test('advanced settings start closed and open in one click', async () => {
  const shown = await render(body())

  assert.match(shown.text(), /Check every/)
  assert.doesNotMatch(
    shown.text(),
    /Usage this week|Manage lessons|Restart conversation|Check all jobs again/,
  )
  await shown.press('Advanced settings')
  assert.match(shown.text(), /Usage this week/)
  assert.match(shown.text(), /Restart conversation/)
  assert.match(shown.text(), /Times per day it can think/)
  await shown.press('Advanced settings')
  assert.doesNotMatch(shown.text(), /Usage this week/)
  await shown.unmount()
})

test('Director activity explains known check reasons and preserves notes and partial summaries', async () => {
  const at = '2026-12-17T20:57:00Z'

  logEntries = [
    { id: '1', at, kind: 'wake', via: 'schedule', outcome: 'skipped', note: 'quiet_hours' },
    { id: '2', at, kind: 'wake', via: 'window', outcome: 'skipped', note: 'focus' },
    {
      id: '3',
      at,
      kind: 'wake',
      via: 'schedule',
      outcome: 'summarized',
      note: 'daily_limit',
      looked: 3,
      items: [
        { sessionId: 's1', title: 'Review the draft', verdict: 'needs_you', reason: 'decision' },
        { sessionId: 's2', title: 'Close the month', verdict: 'finished', reason: 'finished' },
        { sessionId: 's3', title: 'Old job', verdict: 'needs_you', reason: 'a later reason' },
      ],
    },
    { id: '4', at, kind: 'wake', via: 'schedule', outcome: 'summarized', note: 'usage_limit' },
    { id: '5', at, kind: 'wake', via: 'schedule', outcome: 'skipped', note: 'no_model' },
    { id: '6', at, kind: 'wake', via: 'window', outcome: 'failed', note: 'error' },
    { id: '7', at, kind: 'wake', via: 'window', outcome: 'summarized', note: 'unknown_reason' },
    { id: '8', at, kind: 'settings', note: 'focus' },
    { id: '9', at, kind: 'lesson', note: 'A lesson note stays as written.' },
    { id: '10', at, kind: 'wake', via: 'schedule', outcome: 'nothing_new' },
  ]
  const shown = await render(body())

  await shown.press('Advanced settings')
  const activity = dom.document.querySelector('[aria-labelledby="director-activity"]')!
  const rows = [...activity.querySelectorAll(':scope > ul > li')]
  const notes = rows.map((row) => row.querySelectorAll(':scope > p')[1]?.textContent)

  assert.deepEqual(notes, [
    'Quiet hours were active.',
    'Focus mode was on.',
    'The Director reached its daily limit for model checks, so these jobs have no AI analysis.',
    'AI usage reached the limit set for the Director.',
    'No AI model was available for this check.',
    'An error kept the Director from finishing the check.',
    'unknown_reason',
    'focus',
    'A lesson note stays as written.',
    undefined,
  ])
  assert.match(rows[2].textContent ?? '', /Scheduled check: summarized.*looked at 3 jobs/)
  assert.deepEqual(
    [...rows[2].querySelectorAll('ul > li')].map((line) => line.textContent),
    [
      'Needs youReview the draft · Waiting for your answer',
      'FinishedClose the month',
      'Needs youOld job · a later reason',
    ],
  )
  await shown.press('Review the draft')
  assert.equal(opened.at(-1), 's1')
  await shown.unmount()
})

test('turning back on restores the previous mode even after closing the window', async () => {
  mode = 'autonomous'
  const shown = await render(body())

  await shown.press('Director mode')
  assert.equal(mode, 'off')
  assert.doesNotMatch(shown.text(), /Just tell me/)
  await shown.unmount()
  const reopened = await render(body())

  await reopened.press('Director mode')
  assert.equal(mode, 'autonomous')
  await reopened.unmount()
})

test('turning on without a previous mode defaults to learning', async () => {
  mode = 'off'
  const shown = await render(body())

  await shown.press('Director mode')
  assert.equal(mode, 'learning')
  await shown.unmount()
})

test('Check now calls wake now, and the last check summarizes the task results', async () => {
  logEntries = [
    {
      id: 'last',
      at: '2026-12-17T20:57:00Z',
      kind: 'wake',
      outcome: 'summarized',
      looked: 3,
      items: [
        { sessionId: 's1', title: 'One', verdict: 'needs_you' },
        { sessionId: 's2', title: 'Two', verdict: 'finished' },
        { sessionId: 's3', title: 'Three', verdict: 'unblocked' },
      ],
    },
  ]
  const shown = await render(body())

  assert.match(shown.text(), /Last check/)
  assert.match(shown.text(), /Needs you: 1 · Finished: 1 · Unblocked: 1/)
  await shown.press('Check now')
  assert.ok(calls.some((op) => op.kind === 'directorWake' && op.wake === 'now'))
  await shown.unmount()
})

test('the brief shows the Director summary with its lines, and opens the task', async () => {
  directorLines = [
    { sessionId: 's1', title: 'Deploy da API', verdict: 'needs_you', reason: 'Pede a chave' },
  ]
  const seen: string[] = []
  const shown = await render(
    createElement(BriefPanel, {
      teamId: 't1',
      userId: 'u1',
      onOpenSession: (id: string) => seen.push(id),
    }),
  )

  assert.match(shown.text(), /Director summary/)
  assert.match(shown.text(), /Deploy da API/)
  await shown.press('Deploy da API')
  assert.deepEqual(seen, ['s1'])
  assert.deepEqual(
    calls.find((op) => op.kind === 'opened'),
    { kind: 'opened', id: 'director.1' },
  )
  await shown.unmount()
})

test('a Director summary with no lines says nothing needed the person', async () => {
  const shown = await render(
    createElement(BriefPanel, { teamId: 't1', userId: 'u1', onOpenSession: () => undefined }),
  )

  assert.match(shown.text(), /No job needed anything this time/)
  await shown.unmount()
})

test('an older brief without the director field still renders the item', async () => {
  directorLines = undefined
  const shown = await render(
    createElement(BriefPanel, { teamId: 't1', userId: 'u1', onOpenSession: () => undefined }),
  )

  assert.match(shown.text(), /Resumo do Diretor/)
  assert.doesNotMatch(shown.text(), /Director summary/)
  await shown.unmount()
})

test('lessons display optional evidence, confidence, and uncertain attribution badges', async () => {
  lessonRows = [
    {
      id: 'l1',
      scope: 'general',
      words: 'ship it',
      meaning: 'Wait for release approval first.',
      evidence: 'Owner paused release in PR #42',
      confidence: 'high',
      confounded: true,
      createdAt: '2026-12-17T20:00:00Z',
      updatedAt: '2026-12-17T20:00:00Z',
      via: 'chat',
    },
    {
      id: 'l2',
      scope: 'general',
      words: 'legacy rule',
      meaning: 'Older lesson without grounding metadata.',
      createdAt: '2026-12-17T20:00:00Z',
      updatedAt: '2026-12-17T20:00:00Z',
      via: 'window',
    },
  ]
  const shown = await render(
    createElement(DirectorLessons, {
      teamId: 't1',
      userId: 'u1',
      tasks: [],
      onBack: () => opened.push('back'),
    }),
  )

  assert.match(shown.text(), /Owner paused release in PR #42/)
  assert.match(shown.text(), /High confidence/)
  assert.match(shown.text(), /Uncertain attribution/)
  assert.match(shown.text(), /legacy rule/)
  await shown.unmount()
})
