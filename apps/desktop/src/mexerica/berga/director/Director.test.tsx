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
let modelFields: Record<string, unknown> = {}

const view = () => ({
  revision,
  mode,
  intervalMinutes: 60,
  decisionModels: ['gemini', 'jev'],
  models: [{ engine: 'codex', model: 'example-model', effort: 'high' }],
  status: { lessons: 0, tokensThisWeek: 0 },
  ...modelFields,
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
  modelFields = {}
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

  assert.match(shown.text(), /Decision model/)
  assert.match(shown.text(), /Charges may apply/)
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
  assert.match(shown.text(), /AI checks per day/)
  await shown.press('Advanced settings')
  assert.doesNotMatch(shown.text(), /Usage this week/)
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

test('the panel distinguishes a sent turn and queued work from confirmed progress', async () => {
  modelFields = {
    status: {
      nextWakeAt: '2026-12-17T21:10:00Z',
      modelWakesToday: 2,
      noticesToday: 1,
    },
  }
  logEntries = [
    {
      id: 'wake',
      at: '2026-12-17T21:00:00Z',
      kind: 'wake',
      outcome: 'summarized',
      items: [
        { sessionId: 'a', title: 'Tests', verdict: 'unblocked', reason: 'sent_auto' },
        { sessionId: 'b', title: 'Summary', verdict: 'skipped', reason: 'queued' },
        { sessionId: 'c', title: 'Browser', verdict: 'needs_you', reason: 'decision' },
        { sessionId: 'd', title: 'Build', verdict: 'finished', reason: 'checked' },
      ],
    },
  ]
  const shown = await render(body())

  assert.match(shown.text(), /Sent automatically/)
  assert.match(shown.text(), /Queued/)
  assert.match(shown.text(), /Next check/)
  assert.match(shown.text(), /AI checks 2\/12 · Notices 1\/3/)
  await shown.press('Advanced settings')
  assert.match(shown.text(), /Needs a decision/)
  assert.doesNotMatch(shown.text(), /Unblocked|checked|model_needs_you/)
  await shown.unmount()
})

test('the panel explains why a check was skipped', async () => {
  modelFields = { status: { lastSkipReason: 'focus' } }
  const shown = await render(body())

  assert.match(shown.text(), /Waiting for Focus mode to end/)
  assert.doesNotMatch(shown.text(), /No summary/)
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

const personalModel = {
  engine: 'mexerica-engine',
  runtimeId: 'local_owner_device',
  model: 'deepseek/deepseek-v4.1-flash-1214',
}
const connectionId = '3a'.repeat(32)
const available = {
  models: [{ engine: 'berga' }],
  personalModels: [
    { runtimeId: personalModel.runtimeId, label: 'OpenRouter', models: [personalModel.model] },
  ],
  decisionConnections: [
    { id: connectionId, route: 'openrouter-gemini', label: 'Laptop' },
    { id: '2b'.repeat(32), route: 'vercel-jev', label: 'Desktop' },
  ],
}

async function choose(
  press: (button: string) => Promise<void>,
  label: string,
  name: string,
  provider?: string,
) {
  const writes = () => calls.filter((op) => op.kind === 'directorSetSettings')
  const before = writes().length

  await press(label)
  if (provider) {
    const tab = [...dom.document.querySelectorAll('[role="tab"]')].find(
      (item) => item.textContent === provider,
    )

    assert.ok(tab, provider)
    await act(() => tab.click())
    await settle()
    assert.equal(writes().length, before, 'browsing a provider is a preview')
    const option = [...dom.document.querySelectorAll('[role="option"]')].find(
      (item) => item.getAttribute('title') === name,
    )

    assert.ok(option, name)
    await act(() => option.click())
    await settle()
  } else await press(name)
  const sent = writes().at(-1)

  assert.equal(writes().length, before + 1)
  assert.ok(sent && sent.kind === 'directorSetSettings')

  return sent.settings
}

test('saved connections are opt-in and picking a main model does not enable an extra backup', async () => {
  modelFields = available
  const shown = await render(body())

  assert.match(shown.text(), /System default/)
  assert.match(shown.text(), /We recommend DeepSeek V4.1 Flash 1214 with Gemini Decision 2/)
  assert.equal(
    calls.some((op) => op.kind === 'directorSetSettings'),
    false,
  )
  const primary = await choose(shown.press, 'Main model', 'DeepSeek V4.1 Flash 1214', 'OpenRouter')

  assert.deepEqual(primary.models, [personalModel])
  assert.equal(primary.decisionModel, undefined)
  const decision = await choose(
    shown.press,
    'Decision model',
    'Gemini Decision 2 · Laptop',
    'OpenRouter',
  )

  assert.equal(decision.decisionConnection, connectionId)
  assert.equal(decision.decisionModel, null)
  assert.equal(decision.models, undefined)
  await shown.unmount()
})

test('a disconnected decision provider stays visible until cleared and never exposes its id', async () => {
  modelFields = {
    ...available,
    decisionConnection: connectionId,
    decisionConnections: [],
    decisionModels: [],
  }
  const shown = await render(body())

  assert.match(shown.text(), /Unavailable connection/)
  assert.ok(!shown.text().includes(connectionId))
  const changed = await choose(shown.press, 'Decision model', 'Off')

  assert.equal(changed.decisionConnection, null)
  assert.equal(changed.decisionModel, null)
  await shown.unmount()
})

test('the managed Director shows only Mexerica AI even with advanced settings open', async () => {
  modelFields = {
    ...available,
    models: [personalModel],
    managedModels: true,
    decisionConnection: connectionId,
  }
  const shown = await render(body())

  assert.match(shown.text(), /Mexerica AI/)
  await shown.press('Advanced settings')
  assert.doesNotMatch(
    shown.text(),
    /Main model|Decision model|OpenRouter|DeepSeek|Gemini|Add a backup/,
  )
  assert.equal(dom.document.querySelector('[aria-label="Model"]'), null)
  await shown.unmount()
})

test('changing a decision provider on an older server avoids sending new fields', async () => {
  const shown = await render(body())
  const changed = await choose(shown.press, 'Decision model', 'Jev 1.16 · Server', 'TypeSafe')

  assert.equal(changed.decisionModel, 'jev')
  assert.equal('decisionConnection' in changed, false)
  await shown.unmount()
})

test('an account without extra connections keeps the system default without requiring a decision model', async () => {
  modelFields = {
    models: [{ engine: 'berga' }],
    personalModels: [],
    decisionModels: [],
    decisionConnections: [],
  }
  const shown = await render(body())

  assert.match(shown.text(), /System default/)
  assert.match(shown.text(), /Settings → Computers/)
  assert.doesNotMatch(shown.text(), /We recommend/)
  assert.match(shown.text(), /You can use just the main model/)
  assert.equal(
    calls.some((op) => op.kind === 'directorSetSettings'),
    false,
  )
  await shown.unmount()
})

test('a pause blocks both wake buttons and hides the next check', async () => {
  mode = 'autonomous'
  modelFields = {
    autonomousBlockedReason: 'paused',
    status: { nextWakeAt: new Date().toISOString() },
  }
  const shown = await render(body())

  assert.match(shown.text(), /Automatic checks are paused/)
  assert.doesNotMatch(shown.text(), /Next check/)
  await shown.press('Check now')
  await shown.press('Advanced settings')
  await shown.press('Check all jobs again')
  assert.ok(!calls.some((op) => op.kind === 'directorWake'))
  await shown.unmount()
})

test('activity translates settings, hides raw payloads and distinguishes checks from model passes', async () => {
  modelFields = { status: { modelWakesToday: 1, noticesToday: 0, tokensThisWeek: 234 } }
  logEntries = [
    {
      id: 'change',
      kind: 'settings',
      note: 'mode: learning → autonomous\nlocale: en → pt-BR\nmodels: [] → private-id\nrole: null → typed-text\nrole: typed-text → typed-text',
    },
    { id: 'wake', kind: 'wake', classificationCalls: 2, decisionChecks: 0 },
    { id: 'older', kind: 'wake' },
    { id: 'invalid', kind: 'wake', classificationCalls: -1, decisionChecks: 1.5 },
  ]
  const shown = await render(body())

  assert.match(shown.text(), /One AI check can involve several model calls/)
  assert.match(shown.text(), /only a structured summary/)
  await shown.press('Advanced settings')
  assert.match(shown.text(), /Just tell me → Handle it when possible/)
  assert.match(shown.text(), /Language: English \(United States\) → Português \(Brasil\)/)
  assert.doesNotMatch(shown.text(), /locale:|mode: learning|private-id|typed-text/)
  const backup = dom.document.querySelector('button[aria-label="Add a backup"]')

  assert.ok(backup)
  assert.equal(backup.getAttribute('aria-description'), null)
  assert.match(
    shown.text(),
    /Estimated classification input tokens: 234\. Excludes second opinions/,
  )
  assert.match(shown.text(), /Classification passes: 2 · Second-opinion checks: 0/)
  assert.equal(shown.text().match(/Classification passes:/g)?.length, 1)
  assert.equal(shown.text().match(/Second-opinion checks:/g)?.length, 1)
  await shown.unmount()
})

test('Enter and the following blur commit a custom number only once', async () => {
  const { NumberChoice } = await import('./NumberChoice')
  const saves: number[] = []
  const shown = await render(
    createElement(NumberChoice, {
      label: 'Percent',
      inputLabel: 'Custom percent',
      value: 52,
      steps: [50],
      min: 30,
      max: 95,
      format: String,
      onSave: (next: number) => saves.push(next),
      busy: false,
    }),
  )
  const input = dom.document.querySelector('input[aria-label="Custom percent"]')
  const set = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

  assert.ok(input && set)
  await act(() => {
    input.focus()
    set.call(input, '57')
    input.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  await act(() => {
    input.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    input.blur()
  })
  assert.deepEqual(saves, [57])
  await shown.unmount()
})

test('returning to the system default keeps manual backups and a direct choice clears a personal decision', async () => {
  const backup = { engine: 'claude-code', model: 'backup' }

  modelFields = {
    ...available,
    models: [personalModel, backup],
    decisionConnection: '2b'.repeat(32),
  }

  const shown = await render(body())

  assert.match(shown.text(), /Jev 1.16Vercel AI Gateway · Desktop/)
  const standard = await choose(shown.press, 'Main model', 'System default')

  assert.deepEqual(standard.models, [{ engine: 'berga' }, backup])
  const direct = await choose(shown.press, 'Decision model', 'Gemini Decision 2 · Server', 'Google')

  assert.equal(direct.decisionModel, 'gemini')
  assert.equal(direct.decisionConnection, null)
  await shown.unmount()
})

test('a disconnected personal model can be reset in advanced settings without exposing its id', async () => {
  modelFields = {
    ...available,
    models: [personalModel],
    personalModels: [],
  }

  const shown = await render(body())

  await shown.press('Advanced settings')
  assert.ok(!shown.text().includes(personalModel.runtimeId))
  const controls = [
    ...dom.document.querySelectorAll('button[aria-label="Main model"],button[aria-label="Model"]'),
  ]

  assert.equal(controls.length, 2)
  assert.ok(controls.every((control) => control.textContent === 'Unavailable connection'))
  await act(() => controls[1]!.click())
  await settle()
  await shown.press('System default')
  const changed = calls.find((op) => op.kind === 'directorSetSettings')

  assert.ok(changed && changed.kind === 'directorSetSettings')
  assert.deepEqual(changed.settings.models, [{ engine: 'berga' }])
  await shown.unmount()
})

test('a provider preview can be dismissed without a write and reopened at the saved provider', async () => {
  modelFields = { ...available, decisionConnection: connectionId }
  const shown = await render(body())

  await shown.press('Decision model')
  await shown.press('Vercel AI Gateway')
  assert.equal(
    dom.document.querySelector('[role="option"]')?.getAttribute('title'),
    'Jev 1.16 · Desktop',
  )
  const search = dom.document.querySelector('input[role="combobox"]')

  assert.ok(search)
  await act(() => {
    search.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
  })
  await settle()
  assert.equal(dom.document.querySelector('[role="tab"]'), null)
  await shown.press('Decision model')
  assert.equal(
    dom.document.querySelector('[role="tab"][aria-selected="true"]')?.textContent,
    'OpenRouter',
  )
  assert.equal(
    calls.some((op) => op.kind === 'directorSetSettings'),
    false,
  )
  await shown.unmount()
})

test('arrow down and Enter choose a model without typing a search first', async () => {
  modelFields = { ...available, decisionConnection: connectionId }
  const shown = await render(body())

  await shown.press('Decision model')
  await shown.press('Vercel AI Gateway')
  const search = dom.document.querySelector('input[role="combobox"]')

  assert.ok(search)
  for (const key of ['ArrowDown', 'Enter']) {
    await act(() => {
      search.focus()
      search.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      )
    })
    await settle()
  }

  const writes = calls.filter((op) => op.kind === 'directorSetSettings')

  assert.equal(writes.length, 1)
  assert.equal(writes[0]?.settings.decisionConnection, '2b'.repeat(32))
  assert.equal(writes[0]?.settings.decisionModel, null)
  await shown.unmount()
})

test('two connections offering the same model keep distinct selections', async () => {
  modelFields = {
    ...available,
    personalModels: [
      ...available.personalModels,
      {
        runtimeId: 'local_owner_second',
        label: 'Vercel AI Gateway',
        models: [personalModel.model],
      },
    ],
  }
  const shown = await render(body())
  const picked = await choose(
    shown.press,
    'Main model',
    'DeepSeek V4.1 Flash 1214',
    'Vercel AI Gateway',
  )

  assert.deepEqual(picked.models, [{ ...personalModel, runtimeId: 'local_owner_second' }])
  await shown.unmount()
})

test('two computers with the same provider show the device without a server label or id', async () => {
  modelFields = {
    ...available,
    personalModels: [
      {
        runtimeId: 'local_owner_first',
        label: 'OpenRouter - Connection 1 in Laptop',
        models: [personalModel.model],
      },
      {
        runtimeId: 'local_owner_second',
        label: 'OpenRouter - Connection 1 in Desktop',
        models: [personalModel.model],
      },
    ],
  }
  const shown = await render(body())
  const picked = await choose(
    shown.press,
    'Main model',
    'DeepSeek V4.1 Flash 1214 · Connection 1 · Desktop',
    'OpenRouter',
  )

  assert.deepEqual(picked.models, [{ ...personalModel, runtimeId: 'local_owner_second' }])
  assert.doesNotMatch(shown.text(), /local_owner_| in Desktop/)
  await shown.unmount()
})
