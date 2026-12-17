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
let directorLines: unknown[] | undefined = []

const view = () => ({
  revision,
  mode: 'learning',
  intervalMinutes: 60,
  models: [{ engine: 'berga' }],
  status: { lessons: 0, tokensThisWeek: 0 },
})

const answers: Partial<Record<BergaOperation['kind'], () => unknown>> = {
  capabilities: () => capabilities,
  director: view,
  directorLog: () => ({ entries: [] }),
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
      if (op.kind === 'directorSetSettings') return Promise.resolve({ ok: true, value: view() })

      return Promise.resolve({ ok: true, value: answers[op.kind]?.() ?? {} })
    },
  },
})

const { DirectorEntry } = await import('./DirectorEntry')
const { DirectorBody } = await import('./DirectorWindow')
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

  assert.doesNotMatch(shown.text(), /\b(max|ultra)\b/i)
  await shown.press('Off')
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

  await shown.press('Off')
  assert.ok(reads() > before, 'the view is read again after a 409')
  stale = false
  await shown.press('Off')
  const saves = calls.filter((op) => op.kind === 'directorSetSettings')

  assert.equal(saves.at(-1)?.kind === 'directorSetSettings' && saves.at(-1)?.settings.revision, 4)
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

  assert.match(shown.text(), /No task needed anything this time/)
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
