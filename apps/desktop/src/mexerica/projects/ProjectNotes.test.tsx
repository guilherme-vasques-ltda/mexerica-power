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
const calls: ProjectOperation[] = []
const messages: string[] = []

Object.assign(dom, {
  api: {
    mexericaProjects: async (_teamId: string, op: ProjectOperation) => {
      calls.push(op)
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
