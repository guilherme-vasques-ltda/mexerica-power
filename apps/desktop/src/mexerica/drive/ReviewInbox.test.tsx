import assert from 'node:assert/strict'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { DriveRequest } from './contract'

const dom = new Window({ url: 'https://inbox.test/' })

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) Reflect.set(globalThis, key, Reflect.get(dom, key))
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
})
const actions: unknown[] = []

mock.module('./client', () => ({
  driveChoices: async () => ({ bots: [], users: [], groups: [] }),
  reviewAction: async (_team: string, doc: string, change: unknown) => {
    actions.push([doc, change])

    return { ok: true }
  },
}))
mock.module('./useDriveEnabled', () => ({ reviewKey: () => ['requests'] }))
const { ReviewRequest } = await import('./ReviewInbox')
const { createRoot } = await import('react-dom/client')
const item: DriveRequest = {
  id: 'request',
  documentId: 'doc',
  title: 'Contract',
  version: 3,
  current: 4,
  text: 'Friday, please',
  createdAt: '2026-01-01T00:00:00.000Z',
  unavailable: false,
}

test('an accepted request can be resumed or finished; out of reach, it says so and can be finished', async () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  const show = async (change: Partial<DriveRequest>) => {
    await act(async () =>
      root.render(
        <ReviewRequest teamId="team" user="me" item={{ ...item, ...change }} onOpen={() => {}} />,
      ),
    )

    return [...host.querySelectorAll('button')].map((button) => button.textContent)
  }

  assert.deepEqual(await show({}), ['Decline', 'Prepare changes with an Agent'])
  assert.deepEqual(await show({ accepted: true }), ['Mark as done', 'Resume'])
  assert.deepEqual(await show({ accepted: true, text: '', unavailable: true }), ['Mark as done'])
  assert.equal(host.querySelector('blockquote')?.textContent, 'Unavailable')
  await act(async () => host.querySelector('button')!.click())
  assert.deepEqual(actions, [['doc', { action: 'prepared', id: 'request' }]])
  await act(async () => root.unmount())
})
