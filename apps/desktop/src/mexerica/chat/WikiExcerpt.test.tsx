import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AppSelectOption } from '../../components/ui/select'
import type { DriveOperation } from '../drive/contract'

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

const wiki = {
  scope: 'team',
  id: 'public',
  title: 'Release notes',
  content: 'Selection\nPrivate draft text',
  version: 3,
  publishedVersion: 3,
  updatedAt: '2026-03-10',
  archived: false,
}
const drafts: string[] = []
const errors: string[] = []
const calls: DriveOperation[] = []
const warn = (message: string) => errors.push(message)

mock.module('../../components/ui/toast', () => ({ toast: { error: warn, apiError: warn } }))
mock.module('../../components/ui/select', () => ({
  AppSelect: ({
    options,
    onValueChange,
  }: {
    options: AppSelectOption[]
    onValueChange: (value: string) => void
  }) =>
    options.map(({ value, label }) => (
      <button key={value} onClick={() => onValueChange(value)}>
        {label}
      </button>
    )),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { WikiExcerpt } = await import('./WikiExcerpt')
const body = dom.document.body
const host = dom.document.createElement('div')

body.append(host)
let root: ReturnType<typeof createRoot>

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  drafts.length = 0
  errors.length = 0
  calls.length = 0
})

async function click(label: string) {
  const found = [...body.querySelectorAll('button')].find((item) => item.textContent === label)

  assert.ok(found && !found.disabled, label)
  await act(async () => found.click())
}

async function quote(recheck: typeof wiki | null) {
  Object.assign(dom, {
    api: {
      mexericaDrive: async (team: string, operation: DriveOperation) => {
        assert.equal(team, 'team')
        calls.push(operation)
        if (operation.kind === 'list') {
          assert.equal(operation.wiki, true)

          return {
            ok: true,
            value: [
              wiki,
              { ...wiki, archived: true, title: 'Archived' },
              { ...wiki, title: 'Draft only', version: 4 },
            ],
          }
        }
        assert.deepEqual(operation, { kind: 'read', version: 'wiki', id: 'public' })
        if (calls.length === 2) return { ok: true, value: wiki }

        return recheck ? { ok: true, value: recheck } : { ok: false, status: 404 }
      },
    },
  })
  root = createRoot(host as unknown as HTMLElement)
  await act(async () =>
    root.render(
      <WikiExcerpt
        teamId="team"
        userId="viewer"
        onClose={() => assert.fail('Unexpected dismissal')}
        onInsert={(text) => drafts.push(text)}
      />,
    ),
  )
  assert.doesNotMatch(body.textContent, /Archived|Draft only/)
  await click('Release notes')
  const field = body.querySelector('textarea')

  assert.ok(field?.readOnly)
  await act(async () => {
    field.focus()
    field.setSelectionRange(0, 9)
    field.dispatchEvent(new dom.MouseEvent('mouseup', { bubbles: true }))
  })
  assert.equal(drafts.length, 0)
  await click('Add to draft')
  assert.equal(calls.length, 3)
}

test('only the selected text and the published source reach the draft', async () => {
  await quote(wiki)
  assert.equal(drafts.length, 1)
  assert.match(drafts[0] ?? '', /^Wiki · Release notes · Version 3 · .+\n> Selection$/u)
  assert.deepEqual(errors, [])
})

test('a different publication cannot replace the selection on insert', async () => {
  await quote({ ...wiki, version: 4, publishedVersion: 4 })
  assert.equal(errors.length, 1)
  assert.deepEqual(drafts, [])
})

test('a withdrawn page cannot be inserted from cache', async () => {
  await quote(null)
  assert.equal(errors.length, 1)
  assert.deepEqual(drafts, [])
})
