import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ToastAction } from '../../components/ui/toast'
import type { BergaAttentionItem } from './contract'

type Receipt = { id: string; title: string; action?: ToastAction; timeoutMs?: number }

let notes: Receipt[]
let closed: string[]
let errors: string[]

mock.module('../../components/ui/toast', () => ({
  toast: {
    info: (title: string, _: unknown, opts?: { action?: ToastAction; timeoutMs?: number }) => {
      const id = 'receipt-' + notes.length

      notes.push({ id, title, ...opts })

      return id
    },
    apiError: (title: string) => errors.push(title),
  },
  toastManager: { close: (id: string) => closed.push(id) },
}))

const dom = new Window({ url: 'http://localhost/' })

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { queryClient } = await import('../../lib/query/client')
const { readDismissed } = await import('./attention')
const { attentionQuery } = await import('./queries')
const { useAttention } = await import('./useAttention')

const failed = (key: string): BergaAttentionItem => ({
  kind: 'task_failed',
  title: key,
  key,
  at: '2026-12-28T10:00:00Z',
})

const a = failed('task:A:1')
const aAgain = failed('task:A:2')
const b = failed('task:B:1')

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })

async function run(
  teamId: string,
  initial: BergaAttentionItem[],
  scenario: (view: Awaited<ReturnType<typeof setup>>) => Promise<void>,
) {
  const view = await setup(teamId, initial)

  try {
    await scenario(view)
  } finally {
    await act(() => view.root.unmount())
    queryClient.clear()
  }
}

async function setup(teamId: string, initial: BergaAttentionItem[]) {
  notes = []
  closed = []
  errors = []
  let hold: Promise<void> | undefined
  let latest = initial
  let online = true
  let attention: ReturnType<typeof useAttention> | undefined

  Object.assign(dom, {
    api: {
      mexericaBerga: async (team: string, op: { kind: string }) => {
        assert.equal(op.kind, 'attention', 'Undo can only read notices')
        const items = team === teamId ? latest : []

        await hold
        if (!online) throw new Error('Offline')

        return { ok: true, value: { items } }
      },
    },
  })
  const Probe = ({ team }: { team: string }) => {
    attention = useAttention(team)

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const show = async (team: string, account = 'person') => {
    await act(() =>
      root.render(
        createElement(
          CurrentUserContext.Provider,
          {
            value: { id: account } as NonNullable<
              Parameters<typeof CurrentUserContext.Provider>[0]['value']
            >,
          },
          createElement(Probe, { team }),
        ),
      ),
    )
    await settle()
  }

  await show(teamId)
  assert.deepEqual(attention?.items, initial)

  return {
    root,
    show,
    update: (items: BergaAttentionItem[]) => {
      latest = items
    },
    holdReads: (promise: Promise<void>) => {
      hold = promise
    },
    goOffline: () => {
      online = false
    },
    items: () => attention?.items,
    dismiss: async (item: BergaAttentionItem) => act(() => attention?.dismiss(item)),
    undo: async (note: Receipt) => act(() => note.action?.onClick()),
  }
}

test('sets aside the last notice and restores it without remounting the list', () =>
  run('last', [a], async (view) => {
    await view.dismiss(a)
    assert.deepEqual(view.items(), [])
    assert.equal(notes[0]?.timeoutMs, 5_000)
    assert.equal(notes[0]?.action?.label, 'Undo')
    await view.undo(notes[0]!)
    await settle()
    assert.deepEqual(view.items(), [a])
    assert.deepEqual(readDismissed('person', 'last'), [])
  }))

test('an Undo in flight preserves dismissals made after the read began', () =>
  run('racing', [a, b], async (view) => {
    const read = Promise.withResolvers<void>()

    view.holdReads(read.promise)
    await view.dismiss(a)
    await view.undo(notes[0]!)
    await view.dismiss(b)
    assert.deepEqual(closed, [notes[0]?.id])
    read.resolve()
    await settle()
    assert.deepEqual(view.items(), [a])
    assert.deepEqual(readDismissed('person', 'racing'), [b.key])
  }))

test('a second dismissal supersedes the first offer of Undo', () =>
  run('multiple', [a, b], async (view) => {
    await view.dismiss(a)
    await view.dismiss(b)
    await view.undo(notes[0]!)
    await view.undo(notes[1]!)
    await settle()
    assert.deepEqual(view.items(), [b])
    assert.deepEqual(readDismissed('person', 'multiple'), [a.key])
  }))

test('the new occurrence shows and the resolved notice stays dismissed', () =>
  run('resolved', [a], async (view) => {
    await view.dismiss(a)
    view.update([aAgain])
    await view.undo(notes[0]!)
    await settle()
    assert.deepEqual(view.items(), [aAgain])
    assert.equal(notes[1]?.title, 'This notice is no longer available.')
    assert.deepEqual(readDismissed('person', 'resolved'), [a.key])
  }))

test('an Undo does not join a poll that started before the notice was resolved', () =>
  run('old-poll', [a], async (view) => {
    const read = Promise.withResolvers<void>()

    view.holdReads(read.promise)
    const poll = queryClient
      .fetchQuery({ ...attentionQuery('old-poll', 'person'), staleTime: 0 })
      .catch(() => null)

    await Promise.resolve()
    view.holdReads(Promise.resolve())
    view.update([aAgain])
    await view.dismiss(a)
    await view.undo(notes[0]!)
    read.resolve()
    await poll
    await settle()

    assert.deepEqual(view.items(), [aAgain])
    assert.deepEqual(readDismissed('person', 'old-poll'), [a.key])
  }))

test('switching accounts cancels an Undo waiting for a fresh read', () =>
  run('switch', [a], async (view) => {
    const read = Promise.withResolvers<void>()

    view.holdReads(read.promise)
    await view.dismiss(a)
    await view.undo(notes[0]!)
    await view.show('switch', 'another-person')
    read.resolve()
    await settle()
    assert.deepEqual(readDismissed('person', 'switch'), [a.key])
    assert.deepEqual(readDismissed('another-person', 'switch'), [])
    assert.deepEqual(closed, [notes[0]?.id])
  }))

test('when the fresh read fails, keeps the dismissal and reports it', () =>
  run('offline', [a], async (view) => {
    await view.dismiss(a)
    view.goOffline()
    await view.undo(notes[0]!)
    await settle()
    assert.deepEqual(view.items(), [])
    assert.deepEqual(errors, ['Could not restore the notice'])
  }))
