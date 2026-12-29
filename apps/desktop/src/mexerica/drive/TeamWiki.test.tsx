import assert from 'node:assert/strict'

import { notifyManager, QueryClient } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { TeamRole } from '../../types/team'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

notifyManager.setScheduler(queueMicrotask)
const client = new QueryClient()
const doc = { title: 'Guide', id: 'guide', version: 2, updatedAt: '2026-10-15', scope: 'team' }
const saved = [
  { ...doc, title: 'Draft version' },
  { ...doc, title: 'My own', scope: 'personal' },
  { ...doc, title: 'Archived version', archived: true },
]
let withdrawn = false
let enabled = true
const opened: string[] = []

mock.module('../../lib/query/client', () => ({ queryClient: client }))
mock.module('../../views/settings/useAdminName', () => ({ useAdminName: () => null }))
mock.module('./browser', () => ({ DRIVE_RECHECK_MS: 15000 }))
mock.module('./useDriveEnabled', () => ({ useDriveEnabled: () => enabled }))
mock.module('./client', () => ({
  listDocuments: async (_team: string, wiki: boolean, query?: string) =>
    query === 'missing' ? { items: [], unread: 3 } : wiki ? (withdrawn ? [] : [doc]) : saved,
}))
mock.module('./WikiSuggestions', () => ({ WikiSuggestions: () => <span>Wiki suggestions</span> }))
mock.module('./DriveView', () => ({
  DriveView: ({ page, onNavigate }: { page: string; onNavigate: (s: string) => void }) => (
    <button onClick={() => onNavigate(page)}>{page}</button>
  ),
}))
mock.module('./CreateDocument', () => ({
  CreateDocument: ({
    teamOnly,
    onCreated,
  }: {
    teamOnly: boolean
    onCreated: (doc: { id: string }) => void
  }) => <button onClick={() => onCreated(doc)}>{teamOnly ? 'team draft' : 'other'}</button>,
}))
mock.module('../projects/queries', () => ({
  useProjectManagementEnabled: () => true,
  useServerProjects: () => [
    { name: 'Visible project', id: 'p', visibility: 'team' },
    { name: 'Not shared', id: 's', visibility: 'private' },
  ],
}))
mock.module('../../hooks/useInstructions', () => ({
  useInstructions: () => ({
    listing: {
      personal: [{ enabled: true, title: 'My rule' }],
      team: [
        { enabled: true, title: 'Enabled rule', id: '1' },
        { enabled: false, title: 'Disabled rule' },
      ],
    },
  }),
}))

const { createRoot } = await import('react-dom/client')
const { TeamWiki } = await import('./TeamWiki')

test('the Wiki keeps published pages, team documents and live team sources separate', async () => {
  const body = dom.document.body
  const root = createRoot(body as unknown as HTMLElement)
  const render = (role: TeamRole) =>
    act(async () => {
      root.render(
        <TeamWiki
          key={role}
          team={{ id: 'sample', name: 'Sample', role }}
          userId="me"
          onSelect={(id) => opened.push(id)}
          onOpenConversation={() => {}}
        />,
      )
    })
  const click = (text: string) =>
    act(async () => {
      const button = [...body.querySelectorAll('button')].find((b) =>
        b.textContent?.startsWith(text),
      )

      assert.ok(button, text)
      button.click()
    })

  await render('EDITOR')
  assert.ok(body.textContent.includes('Wiki suggestions'))
  assert.ok(!body.textContent.includes('Draft version'))
  await click('Guide')
  await click('team.wiki')
  await click('Documents')
  assert.ok(!body.textContent.includes('Wiki suggestions'))
  assert.ok(!body.textContent.includes('My own'))
  assert.ok(!body.textContent.includes('Archived version'))
  await click('Draft version')
  await click('team.documents')
  await click('New page')
  await click('team draft')
  await click('team.documents')
  await click('Team')
  assert.ok(body.textContent.includes('Enabled rule'))
  assert.ok(body.textContent.includes('Visible project'))
  assert.doesNotMatch(body.textContent, /My rule|Disabled rule|Not shared/)
  await click('Team instructions')
  assert.deepEqual(opened, ['workspace.memories#team-instructions'])
  await render('VIEWER')
  assert.ok(body.textContent.includes('Wiki suggestions'))
  assert.ok(!body.textContent.includes('New page'))
  enabled = false
  await render('EDITOR')
  assert.ok(!body.textContent.includes('Guide'))
  assert.ok(body.textContent.includes('Drive is unavailable'))
  await act(() => root.unmount())
  client.clear()
})

test('a partial Wiki search with no hits offers retry instead of a definitive empty state', async () => {
  const { WikiList } = await import('./WikiList')
  const root = createRoot(dom.document.body as unknown as HTMLElement)

  await act(async () =>
    root.render(<WikiList teamId="other" userId="other" wiki open={() => {}} />),
  )
  const search = dom.document.body.querySelector('input[type=search]')

  assert.ok(search)
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
      search,
      'missing',
    )
    search.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  await act(async () => new Promise((resolve) => setTimeout(resolve, 280)))
  const text = dom.document.body.textContent

  assert.match(text, /only by title: 3/)
  assert.match(text, /Try again/)
  assert.doesNotMatch(text, /No results|Guide/)
  await act(() => root.unmount())
  client.clear()
})

test('a publication withdrawn during a search disappears on the next catalog check', async () => {
  const { WikiList } = await import('./WikiList')
  const root = createRoot(dom.document.body as unknown as HTMLElement)
  const body = dom.document.body

  try {
    await act(async () =>
      root.render(<WikiList teamId="watch" userId="reader" wiki open={() => {}} />),
    )
    const search = body.querySelector('input[type=search]')

    assert.ok(search)
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
        search,
        'guide',
      )
      search.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    await act(async () => new Promise((resolve) => setTimeout(resolve, 280)))
    assert.match(body.textContent, /Guide/)
    withdrawn = true
    await act(async () => {
      await client.refetchQueries({ predicate: (entry) => entry.queryKey.at(-1) === 'coverage' })
    })
    assert.doesNotMatch(body.textContent, /Guide/)
  } finally {
    withdrawn = false
    await act(() => root.unmount())
    client.clear()
  }
})
