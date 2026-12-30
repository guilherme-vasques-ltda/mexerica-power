import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { SourceWatchOperation, WatchView } from './contract'

const dom = new Window({ url: 'https://mexerica.example.test' })
const url = 'https://shop.example.test/returns'
const original = 'The deadline for returns is 30 days.'
const replacement = 'The deadline for returns is 15 days.'
const observedAt = '2026-12-21T12:00:00.000Z'
const calls: SourceWatchOperation[] = []
const base: WatchView = {
  id: 'watch-1',
  revision: 'checked-once',
  service: 'exa',
  url,
  status: 'ready',
  evidence: { excerpt: original, checkedAt: observedAt },
  proposals: [],
}
let shown = base
let saved = 0
let on = true
let lookup: Promise<WatchView> | undefined

Object.assign(dom, {
  api: {
    mexericaDrive: async (_: string, op: SourceWatchOperation | { kind: 'capabilities' }) => {
      if (op.kind === 'capabilities') return { ok: true, value: { driveSourceWatches: on } }
      calls.push(op)
      if (op.kind === 'sourceWatches') return { ok: true, value: { watches: [base] } }
      if (op.kind === 'sourceWatch') return { ok: true, value: lookup ? await lookup : shown }
      if (op.kind === 'approveSourceWatch') return { ok: true, value: { version: 2 } }
      if (op.kind === 'checkSourceWatch') {
        shown = {
          ...base,
          revision: 'checked-twice',
          evidence: { excerpt: replacement, checkedAt: observedAt },
          proposals: [
            {
              documentId: 'guide',
              title: 'Guide',
              version: 1,
              sequence: 1,
              offset: 0,
              original,
              replacement,
            },
          ],
        }

        return { ok: true, value: shown }
      }

      return { ok: true, value: { ok: true } }
    },
  },
})
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}
dom.localStorage.setItem('nuphos.locale', 'en')

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { SourceWatchAction } = await import('./SourceWatch')
const { watchDetail } = await import('./client')
let root: ReturnType<typeof createRoot>
const slot = document.createElement('div')

document.body.append(slot)

async function settle(work: () => void) {
  await act(async () => {
    work()
    await new Promise((resolve) => setTimeout(resolve, 80))
  })
}

async function show() {
  root = createRoot(slot)
  await settle(() =>
    root.render(
      <SourceWatchAction
        teamId="team"
        userId="owner"
        currentId="guide"
        agents={[]}
        onRevision={() => saved++}
      />,
    ),
  )
  await settle(() => {})
}

async function click(text: string, within: ParentNode = document) {
  const button = [...within.querySelectorAll('button')].find((one) => one.textContent === text)

  assert.ok(button && !button.disabled, text)
  await settle(() => button.click())
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  calls.length = 0
  shown = base
  saved = 0
  on = true
  lookup = undefined
})

test('reopening shows the last source and a revision requires a separate approval', async () => {
  await show()
  await click('Follow sources')
  assert.match(document.body.textContent!, /No passages need revision/u)
  assert(!calls.some((call) => call.kind === 'checkSourceWatch'))

  await click('Check source')
  assert.match(document.body.textContent!, /Original statement/u)
  assert.match(document.body.textContent!, /Proposed correction/u)
  await click('Create revision')
  assert(!calls.some((call) => call.kind === 'approveSourceWatch'))

  // A refresh while the person is approving must not substitute a newer source revision.
  await settle(() =>
    queryClient.setQueryData(watchDetail('team', 'owner', 'watch-1').queryKey, {
      ...shown,
      revision: 'unreviewed',
    }),
  )
  const confirm = document.querySelector('[role=alertdialog]')

  assert.ok(confirm)
  await click('Create revision', confirm)
  assert.deepEqual(
    calls.find((call) => call.kind === 'approveSourceWatch'),
    {
      kind: 'approveSourceWatch',
      id: 'watch-1',
      approval: { revision: 'checked-twice', documentId: 'guide', version: 1, sequence: 1 },
    },
  )
  assert.equal(saved, 1)
  await click('Stop following')
  assert(calls.some((call) => call.kind === 'stopSourceWatch'))
})

test('an older server does not show source watches', async () => {
  on = false
  await show()
  assert.doesNotMatch(slot.textContent!, /Follow sources/u)
})

test('a private proposal in cache stays hidden until access is checked again', async () => {
  const staleText = 'An old private proposal'
  let release: (answer: WatchView) => void = () => {}

  lookup = new Promise<WatchView>((resolve) => {
    release = resolve
  })
  queryClient.setQueryData(watchDetail('team', 'owner', 'watch-1').queryKey, {
    ...base,
    proposals: [
      {
        documentId: 'guide',
        title: 'Guide',
        version: 1,
        sequence: 1,
        offset: 0,
        original: staleText,
        replacement,
      },
    ],
  })

  await show()
  await click('Follow sources')
  assert.doesNotMatch(document.body.textContent!, /An old private proposal/u)
  await settle(() => release({ ...base, status: 'blocked' }))
  assert.match(document.body.textContent!, /The source or a document is unavailable/u)
  assert.doesNotMatch(document.body.textContent!, /An old private proposal/u)
})
