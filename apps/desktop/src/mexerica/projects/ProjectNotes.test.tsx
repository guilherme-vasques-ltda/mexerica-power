import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ProjectOperation } from './contract'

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

const team = 'team-a'
const projectId = '00000000-0000-4000-8000-000000000001'
const noteId = '00000000-0000-4000-8000-000000000002'
let capabilities: Record<string, number> = { projects: 1, projectNotes: 1 }
const calls: ProjectOperation[] = []
const messages: string[] = []
let elsewhere: 'changed' | 'forgotten' | 'moved' | undefined

Object.assign(dom, {
  api: {
    mexericaProjects: async (_teamId: string, op: ProjectOperation) => {
      calls.push(op)
      if (op.kind === 'capabilities') return { ok: true, value: capabilities }
      if (op.kind === 'privateNotes')
        return {
          ok: true,
          value: {
            key: 'none',
            rolledBack: false,
            items: [{ id: 'mine', kind: 'note', text: 'Só para mim.', version: 1, updatedAt: '' }],
          },
        }
      if (op.kind === 'notes')
        return {
          ok: true,
          value: {
            items: [
              ...(capabilities.projectWiki && !capabilities.legacyRows
                ? [
                    {
                      id: '00000000-0000-4000-8000-000000000003',
                      kind: 'note',
                      text: 'Manual de devolução',
                      version: 1,
                      contentRevision: 1,
                      references: [{ id: noteId, revision: 1 }],
                      updatedAt: '2026-12-27',
                      canManage: true,
                    },
                  ]
                : []),
              {
                ...(capabilities.projectWiki && !capabilities.legacyRows
                  ? { contentRevision: 2, updatedAt: '2026-12-28', references: [] }
                  : {}),
                structured: Boolean(capabilities.structured),
                id: noteId,
                kind: 'decision',
                text:
                  elsewhere === 'changed' ? 'O caixa dá o desconto.' : 'A API calcula o desconto.',
                version: elsewhere ? 3 : 2,
                canManage: true,
              },
            ].filter((item) => elsewhere !== 'forgotten' || item.id !== noteId),
          },
        }

      return { ok: true, value: {} }
    },
  },
})

let viewer = false

mock.module('../../hooks/useTeamRole', () => ({
  useTeamRole: () => (viewer ? 'VIEWER' : 'EDITOR'),
}))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
const notify = (text: string) => messages.push(text)

mock.module('../../components/ui/toast', () => ({
  toast: { success: notify, error: notify, apiError: notify },
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { decisionKey } = await import('./decision-queries')
const { ProjectNotes } = await import('./ProjectNotes')
const { claimUnsavedText } = await import('../unsaved-text/kept')
const container = dom.document.createElement('div')
const body = dom.document.body
let root: ReturnType<typeof createRoot>

body.append(container)

async function render() {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<ProjectNotes teamId={team} projectId={projectId} />))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  capabilities = { projects: 1, projectNotes: 1 }
  viewer = false
  elsewhere = undefined
  calls.length = 0
  messages.length = 0
})

function button(label: string) {
  const match = [...body.querySelectorAll('button')].find(
    (item) => item.textContent === label || item.getAttribute('aria-label') === label,
  )

  assert.ok(match, `Missing ${label} in ${body.textContent}`)

  return match
}

test('the project memory lists what the server keeps and adds a decision', async () => {
  await render()
  assert.ok(body.textContent?.includes('A API calcula o desconto.'))
  const field = body.querySelector('textarea')
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

  assert.ok(field && setter)
  await act(async () => {
    setter.call(field, 'Web só exibe o valor.')
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  await act(async () => button('Add').click())
  assert.deepEqual(
    calls.find((op) => op.kind === 'addNote'),
    {
      kind: 'addNote',
      projectId,
      note: { kind: 'decision', text: 'Web só exibe o valor.' },
    },
  )
  assert.deepEqual(messages, [])
})

test('the buttons of each note say which note they act on', async () => {
  capabilities = { projects: 1, projectNotes: 1, sealedProjectNotes: 1 }
  await render()
  const said = [...body.querySelectorAll('button[aria-describedby]')].map((item) => [
    item.getAttribute('aria-label'),
    body.querySelector(`[id="${item.getAttribute('aria-describedby') ?? ''}"]`)?.textContent,
  ])

  assert.deepEqual(said, [
    ['Edit', 'Só para mim.'],
    ['Delete forever', 'Só para mim.'],
    ['Edit', 'A API calcula o desconto.'],
    ['Forget', 'A API calcula o desconto.'],
  ])
})

async function write(text: string) {
  const field = body.querySelector('textarea')
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

  assert.ok(field && setter)
  await act(async () => {
    setter.call(field, text)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

test('a note half written is back after the app closes, with who reads it, until it is added', async () => {
  const reopen = async () => {
    await act(async () => root.unmount())
    await render()
  }

  claimUnsavedText('owner')
  capabilities = { projects: 1, projectNotes: 1, sealedProjectNotes: 1 }
  await render()
  await write('Só para mim.')
  // Before the server says so again, it must not turn into a note of the project.
  capabilities = { projects: 1, projectNotes: 1 }
  queryClient.clear()
  await reopen()
  assert.equal(written(), 'Só para mim.')
  await press('Add')
  assert.ok(calls.some((op) => op.kind === 'addPrivate'))
  assert.ok(!calls.some((op) => op.kind === 'addNote'))
  await reopen()
  assert.equal(written(), '')
  dom.localStorage.clear()
})

const written = () => body.querySelector('textarea')?.value
const asked = () => body.querySelector('[role="alertdialog"]')?.textContent ?? ''
const press = (label: string) => act(async () => button(label).click())

test('editing a note asks before it takes the place of a new one half written', async () => {
  await render()
  await write('Metade de uma decisão')
  await press('Edit')
  assert.match(asked(), /Discard this note\?What you wrote in this new note is not saved\./)
  assert.equal(written(), 'Metade de uma decisão')
  await press('Keep editing')
  assert.equal(asked(), '')
  assert.equal(written(), 'Metade de uma decisão')
  await press('Edit')
  await press('Discard')
  assert.equal(asked(), '')
  assert.equal(written(), 'A API calcula o desconto.')
  assert.equal(
    calls.some((op) => op.kind === 'addNote'),
    false,
  )
})

test('a private note asks the same, and only while the note being edited was changed', async () => {
  capabilities = { projects: 1, projectNotes: 1, sealedProjectNotes: 1 }
  await render()
  await press('Edit')
  assert.equal(written(), 'Só para mim.')
  const shared = [...body.querySelectorAll<HTMLElement>('button[aria-label="Edit"]')][1]

  await act(async () => shared?.click())
  assert.equal(asked(), '')
  assert.equal(written(), 'A API calcula o desconto.')
  await write('A API calcula e arredonda.')
  await press('Edit')
  assert.match(asked(), /Discard changes\?This note has changes that are not saved yet\./)
  await press('Discard')
  assert.equal(written(), 'Só para mim.')
})

const readAgain = () => act(async () => queryClient.invalidateQueries())

test('a note changed elsewhere while it is edited keeps the typed text and saves over the new version', async () => {
  await render()
  await press('Edit')
  await write('A API calcula e arredonda.')
  elsewhere = 'moved'
  await readAgain()
  assert.doesNotMatch(body.textContent, /changed elsewhere/)
  elsewhere = 'changed'
  await readAgain()
  assert.equal(written(), 'A API calcula e arredonda.')
  assert.match(body.textContent, /changed elsewhere.*Current version: O caixa dá o desconto\./)
  await press('Save')
  const op = calls.find((o) => o.kind === 'editNote')

  assert.equal(op?.version, 3)
  assert.equal(op?.note.text, 'A API calcula e arredonda.')
  assert.doesNotMatch(body.textContent, /changed elsewhere/)
})

test('a note forgotten elsewhere while it is edited leaves the typed text to be added as a new one', async () => {
  await render()
  await press('Edit')
  await write('A API calcula e arredonda.')
  elsewhere = 'forgotten'
  await readAgain()
  assert.equal(written(), 'A API calcula e arredonda.')
  assert.match(body.textContent, /This note was deleted elsewhere/)
  await press('Add')
  assert.ok(!calls.some((op) => op.kind === 'editNote'))
  assert.equal(calls.find((op) => op.kind === 'addNote')?.note.text, 'A API calcula e arredonda.')
  assert.equal(written(), '')
})

test('a private note is deleted for good only after the person confirms', async () => {
  capabilities = { projects: 1, projectNotes: 1, sealedProjectNotes: 1 }
  await render()
  await press('Delete forever')
  assert.match(asked(), /Delete this note\?Só para mim\..*cannot be undone/)
  await press('Cancel')
  assert.ok(!calls.some((op) => op.kind === ('dropPrivate' as string)))
  await press('Delete forever')
  const confirm = body.querySelector('[role=alertdialog] button:last-child')

  await act(async () => (confirm as unknown as HTMLElement).click())
  assert.ok(calls.some((op) => op.kind === ('dropPrivate' as string)))
})

test('with nothing written, a note opens to be edited at once', async () => {
  await render()
  await press('Edit')
  assert.equal(asked(), '')
  assert.equal(written(), 'A API calcula o desconto.')
})

test('forgetting checks the version and refreshes the same project in the decision explorer', async () => {
  const key = [...decisionKey({ teamId: team, projectId, userId: 'owner' }), 'list']

  queryClient.setQueryData(key, [{ id: noteId }])
  await render()
  await press('Forget')
  assert.match(asked(), /A API calcula o desconto/)
  await press('Cancel')
  assert.ok(!calls.some((op) => op.kind === 'dropNote'))
  assert.equal(queryClient.getQueryState(key)?.isInvalidated, false)
  await press('Forget')
  const confirm = body.querySelector('[role=alertdialog] button:last-child')

  assert.ok(confirm)
  await act(async () => (confirm as unknown as HTMLElement).click())
  assert.equal(queryClient.getQueryState(key)?.isInvalidated, true)
  assert.deepEqual(
    calls.find((op) => op.kind === 'dropNote'),
    {
      kind: 'dropNote',
      projectId,
      noteId,
      version: 2,
      purge: false,
    },
  )
})

test('the Wiki filters active notes without losing a draft, then reviews a changed decision', async () => {
  capabilities = { projects: 1, projectNotes: 1, projectWiki: 1 }
  await render()
  const search = body.querySelector('input[type=search]')
  const field = body.querySelector('textarea')

  assert.ok(search && field)
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set?.call(
      field,
      'Keep this draft',
    )
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
      search,
      'DEVOLUCAO',
    )
    search.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  assert.ok(body.textContent.includes('Manual de devolução'))
  assert.ok(body.textContent.includes('Needs review'))
  await act(async () => button('Mark as reviewed').click())
  const op = calls.find((o) => o.kind === 'editNote')

  assert.deepEqual(op?.note.references, [{ id: noteId, revision: 2 }])
  assert.equal(field.value, 'Keep this draft')
})

test('a structured decision can be cited or forgotten but only edited with its conditions', async () => {
  capabilities = { projects: 1, projectNotes: 1, projectWiki: 1, structured: 1 }
  await render()
  assert.ok(body.textContent?.includes('A API calcula o desconto.'))
  assert.equal(body.querySelectorAll('[aria-label="Edit"]').length, 1)
  assert.equal(body.querySelectorAll('[aria-label="Forget"]').length, 2)
  assert.ok(body.textContent.includes('Needs review'))
})

test('cached capabilities do not offer unsupported citations after a server downgrade', async () => {
  capabilities = { projects: 1, projectNotes: 1, projectWiki: 1, legacyRows: 1 }
  await render()
  await press('Edit')
  assert.equal(written(), 'A API calcula o desconto.')
  assert.ok(!body.textContent?.includes('Citations'))
  assert.equal(body.querySelector('input[type=search]'), null)
})

test('the team role keeps shared notes read-only even when a legacy server reports authorship', async () => {
  viewer = true
  await render()
  assert.equal(body.querySelector('textarea')?.disabled, true)
  assert.equal(button('Add').disabled, true)
  assert.equal(body.querySelector('button[aria-label="Kind"]')?.hasAttribute('disabled'), true)
  assert.equal(body.querySelector('[aria-label="Edit"]'), null)
  assert.equal(body.querySelector('[aria-label="Forget"]'), null)
})
