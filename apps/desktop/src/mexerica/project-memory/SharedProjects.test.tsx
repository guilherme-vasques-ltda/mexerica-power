// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type {
  MemoryProject,
  ProjectCommand,
  ProjectResult,
  SharedCommand,
  SharedProject,
} from './contract'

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

const teamId = 'team-a'
const local: MemoryProject = {
  id: 'local',
  revision: 'local-v1',
  name: 'Local name',
  enabled: true,
  note: 'Draft notes',
  folders: ['/private'],
  personalId: 'hidden',
  wikiId: 'hidden',
  decisions: [
    { text: 'Reviewed decision', sessionId: 'session', messageId: 'reply', observedAt: 100 },
    { text: 'Unselected text', sessionId: 'session', messageId: 'second', observedAt: 101 },
  ],
}
const synced: SharedProject = {
  id: 'shared-01',
  role: 'owner',
  name: 'Synced',
  note: 'Server notes',
  decisions: ['Approved'],
  revision: 4,
  grants: [{ id: 'reader', role: 'reader' }],
}
const calls: SharedCommand[] = []
const notifications: string[] = []
let role: SharedProject['role'] = 'owner'
let unavailable = false
let conflict = false

Object.assign(dom, {
  api: {
    projectMemory: async (team: string, cmd: ProjectCommand): Promise<ProjectResult> => {
      assert.equal(team, teamId)
      if (cmd.kind === 'list') return { projects: [local] }
      assert.equal(cmd.kind, 'sync')
      const request = cmd.request

      calls.push(request)
      if (request.action === 'list')
        return {
          projects: [],
          directory: {
            items: [{ id: synced.id, name: synced.name, role }],
            people: [{ id: 'reader', name: 'Alice' }],
          },
        }
      if (unavailable) throw new Error('Revoked')
      if (request.action !== 'read' && conflict) return { projects: [], conflict: true }

      return { projects: [], shared: { ...synced, role } }
    },
  },
})
const notify = (text: string) => notifications.push(text)

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
mock.module('../../components/ui/toast', () => ({ toast: { error: notify, apiError: notify } }))
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { SharedProjects } = await import('./SharedProjects')
const { LinkedSharedProject } = await import('./LinkedDocuments')
const body = dom.document.body
const container = dom.document.createElement('div')
let root: ReturnType<typeof createRoot>

body.append(container)

async function mount(node = <SharedProjects teamId={teamId} />) {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(node))
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  calls.length = 0
  notifications.length = 0
  role = 'owner'
  unavailable = false
  conflict = false
})

function button(label: string) {
  const item = [...body.querySelectorAll('button')].find((el) => el.textContent === label)

  assert.ok(item, `Missing ${label} in ${body.textContent}`)

  return item
}
const click = (label: string) => act(async () => button(label).click())

async function select(label: string) {
  const control = body.querySelector('[role=combobox]')

  assert.ok(control)
  await act(async () => {
    control.dispatchEvent(new dom.KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }))
  })
  const option = [...body.querySelectorAll('[role=option]')].find((el) =>
    el.textContent.startsWith(label),
  )

  assert.ok(option instanceof dom.HTMLElement)
  await act(async () => option.click())
}

test('sync starts blank and sends only deliberately copied name and decision, without private chat identifiers', async () => {
  await mount()
  await click('Create synced project')
  assert.equal(body.querySelector('input')?.value, '')
  assert.equal(body.querySelector('textarea')?.value, '')
  assert.equal(button('Save and sync').disabled, true)
  const disclosure = body.querySelector('summary')

  assert.ok(disclosure)
  await act(async () => disclosure.click())
  await select(local.name)
  await click('Copy project name')
  await click('Copy decision')
  assert.deepEqual(calls, [{ action: 'list' }])
  await click('Save and sync')
  assert.deepEqual(
    calls.find((c) => c.action === 'create'),
    {
      action: 'create',
      content: { name: local.name, note: '', decisions: ['Reviewed decision'] },
      grants: [],
    },
  )
  assert.deepEqual(notifications, [])
})

test('the owner can revoke access without submitting or modifying private content', async () => {
  await mount()
  await click('Manage access')
  assert.match(body.textContent, /Alice/)
  assert.equal(body.querySelector('textarea'), null)
  await click('Remove')
  await click('Save access')
  assert.deepEqual(
    calls.find((c) => c.action === 'access'),
    { action: 'access', id: synced.id, revision: synced.revision, grants: [] },
  )
})

test('the editor receives no grant controls and stale saves retain the draft until review', async () => {
  role = 'editor'
  conflict = true
  await mount()
  assert.doesNotMatch(body.textContent, /Manage access/)
  await click('Open')
  assert.equal(body.querySelector('textarea')?.value, synced.note)
  await click('Save and sync')
  assert.equal(button('Save and sync').disabled, true)
  assert.equal(body.querySelector('textarea')?.value, synced.note)
  assert.deepEqual(notifications, ['Project settings changed. Reopen to review them.'])
  assert.deepEqual(
    calls.find((c) => c.action === 'edit'),
    {
      action: 'edit',
      id: synced.id,
      revision: synced.revision,
      content: { name: synced.name, note: synced.note, decisions: synced.decisions },
    },
  )
})

test('a reader cannot change the contents and a failed revalidation removes them', async () => {
  role = 'reader'
  await mount()
  await click('Open')
  assert.equal(body.querySelector('textarea')?.readOnly, true)
  assert.doesNotMatch(body.textContent, /Save and sync|Manage access/)
  unavailable = true
  await act(async () => {
    await queryClient.invalidateQueries()
  })
  assert.equal(body.querySelector('textarea'), null)
  assert.match(body.textContent, /Unavailable/)
})

test('linking is explicit and selects by server identity', async () => {
  const selected: (string | undefined)[] = []

  await mount(<LinkedSharedProject teamId={teamId} onChange={(id) => selected.push(id)} />)
  assert.deepEqual(calls, [])
  await click('Link a synced project')
  await select(synced.name)
  assert.deepEqual(calls, [{ action: 'list' }])
  assert.deepEqual(selected, [synced.id])
})

const readAgain = () =>
  act(async () => {
    await queryClient.invalidateQueries()
  })

test('a failed read hides the project and gives back what was typed', async () => {
  await mount()
  await click('Open')
  const field = body.querySelector('textarea')
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

  assert.ok(field && setter)
  await act(async () => {
    setter.call(field, 'My own words')
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  unavailable = true
  await readAgain()
  assert.match(body.textContent, /Unavailable/)
  assert.equal(body.querySelector('textarea'), null)
  unavailable = false
  await readAgain()
  assert.equal(body.querySelector('textarea')?.value, 'My own words')
})

test('a deletion waiting for confirmation does not come back after a failed read', async () => {
  await mount()
  await click('Manage access')
  await click('Delete synced project')
  assert.ok(body.querySelector('[role=alertdialog]'))
  unavailable = true
  await readAgain()
  unavailable = false
  await readAgain()
  assert.ok(button('Delete synced project'))
  assert.equal(body.querySelector('[role=alertdialog]'), null)
})
