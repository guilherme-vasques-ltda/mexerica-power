// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'

import type { ChangedFileView, TaskChanges } from '../project-workspaces/contract.ts'

const rows = 500
const patch = `@@ -1,${String(rows)} +1,${String(rows)} @@\n${' a line of code that is already here before\n'.repeat(rows)}`
const files: ChangedFileView[] = Array.from({ length: 10 }, (_, index) => ({
  path: `src/file${String(index)}.ts`,
  status: 'modified',
  additions: 0,
  deletions: 0,
  patch,
}))

const dom = new Window({ url: 'https://near-screen.test/' })
const nearScreen = new Map<Element, () => void>()

class Observer {
  private callback: (entries: { isIntersecting: boolean }[]) => void
  private seen: Element | undefined

  constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
    this.callback = callback
  }

  observe(element: Element) {
    this.seen = element
    nearScreen.set(element, () => this.callback([{ isIntersecting: true }]))
  }

  disconnect() {
    if (this.seen) nearScreen.delete(this.seen)
  }
}

const changes = { state: 'ready', base: 'abc', files, omittedFiles: 0, truncated: false }
const browser: Record<string, unknown> = {
  window: Object.assign(dom, {
    api: { projectWorkspace: () => Promise.resolve(changes as TaskChanges) },
  }),
  navigator: dom.navigator,
  Event: dom.Event,
  IntersectionObserver: Observer,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis) && !(key in browser)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { TurnChangesPanel } = await import('./TurnChangesPanel.tsx')
const { filesDrawnAtOnce } = await import('./useDrawnNearScreen.ts')

const card = (index: number) =>
  document.getElementById(`changed-file:src/file${String(index)}.ts`) as HTMLElement
const drawnRows = (index: number) => card(index).querySelectorAll('[data-line-new]').length

test('an ordinary change is drawn whole, a long one only its first files', () => {
  assert.equal(filesDrawnAtOnce(files.slice(0, 1)), 1)
  assert.equal(filesDrawnAtOnce([{ patch: '+a' }, {}, { patch: null }]), 3)
  assert.equal(filesDrawnAtOnce(files), 2)
})

test('a long change draws a file when it nears the screen or is picked in the tree', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(async () => {
      root.render(<TurnChangesPanel teamId="team" worktreeId="long" visible />)
      await Promise.resolve()
      await Promise.resolve()
    })
    assert.equal(drawnRows(1), rows + 1)
    assert.equal(drawnRows(2), 0)
    // Its name is there to read and to reach by keyboard, and its place is already kept.
    assert.match(card(2).querySelector('button')?.textContent ?? '', /src\/file2\.ts/)
    assert.ok(card(2).querySelector(`[style*="height: ${String((rows + 1) * 20 + 8)}px"]`))

    await act(async () => nearScreen.get(card(2))?.())
    assert.equal(drawnRows(2), rows + 1)
    assert.equal(nearScreen.has(card(2)), false)
    assert.equal(drawnRows(3), 0)

    let drawnBeforeScroll = -1

    card(7).scrollIntoView = () => {
      drawnBeforeScroll = drawnRows(7)
    }
    await act(async () =>
      (document.querySelector('button[title="src/file7.ts"]') as HTMLElement).click(),
    )
    assert.equal(drawnBeforeScroll, rows + 1)
    assert.equal(drawnRows(6), rows + 1)
    assert.equal(drawnRows(5), 0)
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
