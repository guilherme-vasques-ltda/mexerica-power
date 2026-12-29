import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ProjectOperation, ServerProject } from './contract'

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
let canReadCheck = true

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
      if (op.kind === 'readDeliveryCheck')
        return canReadCheck
          ? {
              ok: true,
              value: {
                checkId: noteId,
                canManage: true,
                version: 2,
                status: 'divergent',
                expected: '2027-02-05T18:00:00-03:00',
                checkedAt: '2027-02-04T00:00:00Z',
                items: [
                  {
                    id: noteId,
                    title: 'Draft page',
                    revision: 1,
                    status: 'divergent',
                    value: '2027-02-05T20:00:00-03:00',
                    line: 4,
                  },
                  null,
                ],
              },
            }
          : { ok: false, status: 404, message: 'Not found' }
      if (op.kind === 'notes')
        return {
          ok: true,
          value: {
            items: [
              {
                id: noteId,
                kind: 'decision',
                text: 'A API calcula o desconto.',
                version: 2,
                canManage: true,
              },
            ],
          },
        }

      return { ok: true, value: {} }
    },
  },
})

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
const notify = (text: string) => messages.push(text)

mock.module('../../components/ui/toast', () => ({
  toast: { success: notify, error: notify, apiError: notify },
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { ProjectNotes } = await import('./ProjectNotes')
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
  calls.length = 0
  messages.length = 0
  canReadCheck = true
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

async function write(text: string) {
  const field = body.querySelector('textarea')
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

  assert.ok(field && setter)
  await act(async () => {
    setter.call(field, text)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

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

test('with nothing written, a note opens to be edited at once', async () => {
  await render()
  await press('Edit')
  assert.equal(asked(), '')
  assert.equal(written(), 'A API calcula o desconto.')
})

test('forgetting sends the version it was read at', async () => {
  await render()
  await act(async () => button('Forget').click())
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

test('a decision check shows the two outcomes and removes evidence when access is revoked', async () => {
  capabilities.decisionDeliveryChecks = 1
  capabilities.deliverables = 1
  await render()
  await act(async () => button('Check deliverables').click())
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
  assert.match(body.textContent ?? '', /Different deadline/)
  assert.match(body.textContent ?? '', /Draft page/)
  assert.match(body.textContent ?? '', /Not verified/)
  assert.ok(calls.some(({ kind }) => kind === 'readDeliveryCheck'))
  canReadCheck = false
  await act(async () => button('Check again').click())
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
  assert.doesNotMatch(body.textContent ?? '', /Draft page/)
  assert.match(body.textContent ?? '', /Could not check/)
})
