import assert from 'node:assert/strict'
import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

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
notifyManager.setScheduler(queueMicrotask)

const destination = {
  project: { id: 'pilot', name: 'Pilot', capture: { stamp: 'p' } },
  company: { stamp: 'c' },
}
const selected = { messageId: 'message', text: '30 days' }
const saves: unknown[] = []
const requests: unknown[] = []
const editor: unknown[] = []
let user = 'one'
let allowed = true
let refuseSave = false
let nowhere = false

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: user }) }))
mock.module('../chat-quote/QuotePopover', () => ({
  QuotePopover: ({ onSave }: { onSave?: (s: typeof selected) => void }) =>
    onSave ? <button onClick={() => onSave(selected)}>Select</button> : null,
}))
mock.module('../projects/queries', () => ({
  projectKeys: { all: () => ['project'] },
  useCapability: () => true,
  projectNotesQuery: () => ({ queryKey: ['notes'], queryFn: async () => [] }),
}))
mock.module('../projects/client', () => ({
  ProjectError: class extends Error {},
  request: async (...args: unknown[]) => {
    requests.push(args)
    if (nowhere) return {}

    return allowed ? destination : { company: destination.company }
  },
  addNote: async (...args: unknown[]) => {
    if (refuseSave) throw Object.assign(new Error('Selection unavailable'), { status: 404 })
    saves.push(args)
  },
  editNote: async () => assert.fail('unexpected edit'),
}))
mock.module('../drive/client', () => ({
  driveAccessRejected: (error?: { status?: number }) => error?.status === 404,
  createDocument: async (...args: unknown[]) => {
    saves.push(args)

    return { id: 'draft' }
  },
}))
mock.module('../drive/open', () => ({
  openDriveDocument: (...args: unknown[]) => editor.push(args),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { WikiQuotePopover } = await import('./WikiQuotePopover')
const body = dom.document.body
const host = dom.document.createElement('div')
let root: ReturnType<typeof createRoot>

body.append(host)

async function render(externalDirect = false) {
  await act(async () =>
    root.render(
      <WikiQuotePopover
        active
        rootRef={{ current: null }}
        teamId="team"
        sessionId="chat"
        externalDirect={externalDirect}
      />,
    ),
  )
}
async function select() {
  root = createRoot(host as unknown as HTMLElement)
  await render()
  await click('Select')
  assert.deepEqual(requests, [['team', { kind: 'wikiSelection', sessionId: 'chat', ...selected }]])
  assert.equal(body.querySelector('textarea')?.value, '30 days')
}
async function click(label: string) {
  const button = [...body.querySelectorAll('button')].find(
    (node) => node.textContent?.trim() === label,
  )

  assert.ok(button && !button.disabled, 'Missing ' + label + ' in ' + body.textContent)
  await act(async () => button.click())
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
}
afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  requests.length = 0
  saves.length = 0
  editor.length = 0
  user = 'one'
  allowed = true
  refuseSave = false
  nowhere = false
})

test('a project selection needs confirmation, cancellation keeps neither a note nor a draft', async () => {
  await select()
  await click('Cancel')
  assert.deepEqual(saves, [])
  await click('Select')
  await click('Save')
  assert.deepEqual(saves, [
    ['team', 'pilot', { kind: 'decision', text: '30 days', capture: { stamp: 'p' } }],
  ])
  assert.deepEqual(editor, [])
})
test('a private conversation says how to save from it instead of asking for the text again', async () => {
  nowhere = true
  root = createRoot(host as unknown as HTMLElement)
  await render()
  await click('Select')
  assert.match(body.querySelector('[role=alert]')?.textContent ?? '', /conversation is private/)
  assert.equal(body.querySelector('textarea'), null)
})
test('choosing the company creates a personal copy and opens the editor without publishing', async () => {
  await select()
  await click('Team Wiki · Only me')
  const title = body.querySelector('input')
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

  assert.ok(title && setter)
  await act(async () => {
    setter.call(title, 'Returns')
    title.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  await click('Save to Drive')
  assert.deepEqual(saves, [
    [
      'team',
      {
        scope: 'personal',
        folder: '',
        template: false,
        title: 'Returns',
        content: '30 days',
        capture: { stamp: 'c' },
      },
    ],
  ])
  assert.deepEqual(editor, [['team', 'draft']])
})
test('changing accounts drops the preview and external direct conversations have no capture', async () => {
  await select()
  user = 'two'
  await render()
  assert.equal(body.querySelector('textarea'), null)
  user = 'one'
  await render()
  assert.equal(body.querySelector('textarea'), null)
  await render(true)
  assert.ok(!body.textContent?.includes('Select'))
  assert.deepEqual(saves, [])
})

test('losing the project while selecting never moves the excerpt into a personal document', async () => {
  await select()
  allowed = false
  const refresh = () =>
    act(async () => {
      await queryClient.refetchQueries({ queryKey: ['wiki-selection'] })
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

  await refresh()
  assert.match(body.textContent ?? '', /Selection unavailable/)
  assert.equal(body.querySelector('textarea'), null)
  allowed = true
  await refresh()
  assert.equal(body.querySelector('textarea'), null)
  assert.deepEqual(saves, [])
  assert.deepEqual(editor, [])
})

test('a denied save before the next refresh retires the selection immediately', async () => {
  await select()
  refuseSave = true
  await click('Save')
  assert.match(body.textContent ?? '', /Selection unavailable/)
  assert.equal(body.querySelector('textarea'), null)
  assert.deepEqual(saves, [])
})
