// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { DriveAction, DriveDoc } from './contract'
import type { ReactNode } from 'react'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: (element: Element) => dom.getComputedStyle(element as never),
  requestAnimationFrame: (callback: FrameRequestCallback) => dom.requestAnimationFrame(callback),
  cancelAnimationFrame: (id: number) => dom.cancelAnimationFrame(id),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const doc: DriveDoc = {
  id: 'doc',
  scope: 'personal',
  title: 'Title',
  content: 'alpha beta',
  folder: '',
  template: false,
  version: 1,
  updatedAt: '2026-01-01',
  ownerId: 'owner',
  canEdit: true,
  canManage: true,
  canPublish: true,
  archived: false,
  grants: [],
  versions: [],
  comments: [],
}
const actions: { version: number; action: DriveAction }[] = []
let write: (action: DriveAction) => Promise<DriveDoc>
let latest = doc

mock.module('./client', () => ({
  changeDocument: async (_team: string, _id: string, version: number, action: DriveAction) => {
    actions.push({ version, action })

    return write(action)
  },
  readDocument: async () => latest,
  createDocument: async () => doc,
}))
mock.module('../../api', () => ({ api: {} }))
mock.module('../../components/ui/toast', () => ({ toast: { error: () => {}, apiError: () => {} } }))
mock.module('../../components/agent/MessageResponse', () => ({
  MessageResponse: ({ children }: { children: string }) => <article>{children}</article>,
}))
mock.module('../../components/Modal', () => ({
  Modal: ({ open, children, footer }: { open: boolean; children: ReactNode; footer: ReactNode }) =>
    open ? (
      <div>
        {children}
        {footer}
      </div>
    ) : null,
}))
mock.module('../../components/ConfirmDialog', () => ({
  ConfirmDialog: ({
    open,
    description,
    onConfirm,
  }: {
    open: boolean
    description: string
    onConfirm: () => void
  }) =>
    open ? (
      <div>
        {description}
        <button onClick={onConfirm}>Confirm</button>
      </div>
    ) : null,
}))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))

const { createRoot } = await import('react-dom/client')
const { Editor } = await import('./Editor')
const container = dom.document.createElement('div')
let root: ReturnType<typeof createRoot>

dom.document.body.append(container)

async function open(input = doc, wiki = false) {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () =>
    root.render(
      <Editor
        doc={input}
        teamId="team"
        choices={{ users: [], groups: [], bots: [] }}
        wiki={wiki}
        onAsk={() => {}}
        onClose={() => {}}
        onChange={() => {}}
      />,
    ),
  )
}

afterEach(async () => {
  await act(async () => root.unmount())
  dom.sessionStorage.clear()
  actions.length = 0
  latest = doc
})

const body = () => container.querySelector('textarea')!
const button = (text: string) =>
  [...container.querySelectorAll('button')].find((item) => item.textContent === text)!
const click = (text: string) => act(async () => button(text).click())
const debounce = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 950)))

async function type(value: string) {
  const area = body()

  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(
      area,
      value,
    )
    area.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

test('debounces personal writes, then saves newer typing against the acknowledged version', async () => {
  const first = Promise.withResolvers<DriveDoc>()

  write = () => first.promise
  await open()
  await type('one')
  await type('two')
  assert.equal(actions.length, 0)
  await debounce()
  assert.deepEqual(actions, [
    {
      version: 1,
      action: { action: 'edit', title: 'Title', folder: '', template: false, content: 'two' },
    },
  ])
  await type('three')
  await act(async () => first.resolve({ ...doc, version: 2, content: 'two' }))
  assert.equal(body().value, 'three')
  write = async () => ({ ...doc, version: 3, content: 'three' })
  await debounce()
  assert.equal(actions[1].version, 2)
  assert.equal(dom.sessionStorage.length, 0)
})

test('conflicts retain the draft on reload and require explicit confirmation to replace the latest version', async () => {
  write = async () => {
    throw Object.assign(new Error('Conflict'), { status: 409 })
  }
  await open()
  await type('mine')
  await click('Save')
  assert.equal(body().value, 'mine')
  assert.equal(button('Save').disabled, true)
  await act(async () => root.unmount())
  latest = { ...doc, version: 3, content: 'theirs' }
  await open(latest)
  assert.equal(body().value, 'mine')
  await click('Check latest version')
  assert.match(container.textContent, /theirs/)
  await click('Save my version')
  assert.equal(actions.length, 1)
  write = async () => ({ ...latest, content: 'mine', version: 4 })
  await click('Confirm')
  assert.equal(actions[1].version, 3)
  assert.equal(dom.sessionStorage.length, 0)
})

test('publishing confirms the team audience and only publishes the current saved revision', async () => {
  write = async () => ({ ...doc, publishedVersion: 1 })
  await open()
  await click('Publish to Wiki')
  assert.match(container.textContent, /Everyone on the team/)
  assert.equal(actions.length, 0)
  await click('Confirm')
  assert.deepEqual(actions, [{ version: 1, action: { action: 'publish' } }])
})

test('Wiki snapshots remain read-only even with owner flags and cached private metadata', async () => {
  await open(
    {
      ...doc,
      folder: 'private folder',
      comments: [
        {
          id: 'secret',
          version: 1,
          author: 'owner',
          text: 'private comment',
          createdAt: '2026-01-01',
        },
      ],
    },
    true,
  )
  assert.equal(container.querySelector('article')?.textContent, 'alpha beta')
  assert.doesNotMatch(container.textContent, /private|Comments|Publish|Save/)
  assert.equal(container.querySelector('[aria-label="Share document"]'), null)
  assert.equal(container.querySelector('[aria-label="Version history"]'), null)
  await click('Markdown')
  assert.equal(body().readOnly, true)
})
