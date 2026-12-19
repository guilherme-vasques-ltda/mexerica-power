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
const saved: ServerProject = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Loja',
  folder: 'Mexerica/loja',
  repos: [{ fullName: 'acme/loja', branch: 'main' }],
  instructions: 'Use pnpm.',
  visibility: 'team',
  memberIds: [],
  createdBy: 'owner',
  canEdit: true,
  revision: 4,
}
const calls: ProjectOperation[] = []
/** What the dialog asked of the server, past the capabilities check every screen makes. */
const sent = () => calls.filter((op) => op.kind !== 'capabilities')
const messages: string[] = []
let closed = false

Object.assign(dom, {
  api: {
    mexericaProjects: async (_teamId: string, op: ProjectOperation) => {
      calls.push(op)

      return { ok: true, value: { ...saved, revision: saved.revision + 1 } }
    },
    atlasListGithubInstallations: async () => [{ installationId: 1 }],
    atlasListGithubRepositories: async () => [
      { fullName: 'acme/loja', defaultBranch: 'main', archived: false },
      { fullName: 'acme/site', defaultBranch: 'dev', archived: false },
    ],
  },
})

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
mock.module('../../lib/bindingAccess', () => ({
  useTeamMembers: () => [{ id: 'bia', name: 'Bia', username: 'bia', email: '' }],
  memberDisplayName: (member: { name: string }) => member.name,
}))
const notify = (text: string) => messages.push(text)

mock.module('../../components/ui/toast', () => ({
  toast: { success: notify, error: notify, apiError: notify },
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { ProjectDialog } = await import('./ProjectDialog')
const container = dom.document.createElement('div')
const body = dom.document.body
let root: ReturnType<typeof createRoot>

body.append(container)

async function render(project?: ServerProject) {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () =>
    root.render(
      <ProjectDialog
        teamId={team}
        project={project}
        onClose={() => {
          closed = true
        }}
      />,
    ),
  )
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  closed = false
  calls.length = 0
  messages.length = 0
})

function button(label: string) {
  const match = [...body.querySelectorAll('button')].find((item) => item.textContent === label)

  assert.ok(match, `Missing ${label} in ${body.textContent}`)

  return match
}

const click = (label: string) => act(async () => button(label).click())

async function type(selector: string, value: string) {
  const field = body.querySelector(selector)
  const proto =
    field instanceof dom.HTMLTextAreaElement ? dom.HTMLTextAreaElement : dom.HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set

  assert.ok(field && setter)
  await act(async () => {
    setter.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

test('a new project is created with its name, and the team sees it by default', async () => {
  await render()
  assert.equal(button('Create project').disabled, true)
  await type('input', 'Loja nova')
  await click('Create project')
  assert.deepEqual(sent(), [
    {
      kind: 'create',
      project: {
        name: 'Loja nova',
        repos: [],
        instructions: '',
        visibility: 'team',
        memberIds: [],
      },
    },
  ])
  assert.equal(closed, true)
  assert.deepEqual(messages, ['Project created'])
})

test('a branch is changed over the revision it was read at', async () => {
  await render(saved)
  await type('input[aria-label="Branch of acme/loja"]', 'release')
  await click('Save')
  assert.deepEqual(sent(), [
    {
      kind: 'update',
      id: saved.id,
      expectedRevision: 4,
      project: {
        name: 'Loja',
        repos: [{ fullName: 'acme/loja', branch: 'release' }],
        instructions: 'Use pnpm.',
        visibility: 'team',
        memberIds: [],
      },
    },
  ])
})

test('a branch git would refuse never leaves the app', async () => {
  await render(saved)
  await type('input[aria-label="Branch of acme/loja"]', 'a..b')
  await click('Save')
  assert.deepEqual(sent(), [])
  assert.deepEqual(messages, ['Check the branch names.'])
  assert.equal(closed, false)
})

test('someone who cannot change it reads it only', async () => {
  await render({ ...saved, canEdit: false })
  assert.equal(
    [...body.querySelectorAll('button')].some((item) => item.textContent === 'Save'),
    false,
  )
  assert.equal(body.querySelector('fieldset')?.disabled, true)
  await click('Close')
  assert.equal(closed, true)
})

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
const options = () => [...body.querySelectorAll('[role="option"]')].map((item) => item.textContent)

async function press(target: Element, key: string) {
  await act(async () => {
    target.dispatchEvent(new dom.KeyboardEvent('keydown', { key, bubbles: true }))
  })
  await settle()
}

async function openPicker() {
  await render()
  await settle()
  const trigger = body.querySelector('[aria-label="Link a GitHub repository"]') as HTMLElement

  assert.ok(trigger)
  await act(async () => trigger.click())
  await settle()
  const search = body.querySelector('input[aria-label="Search repositories"]') as HTMLInputElement

  assert.ok(search, `Missing search in ${body.textContent}`)

  return search
}

test('the repository list opens with its search focused and narrows as one types', async () => {
  const search = await openPicker()

  assert.equal(dom.document.activeElement, search)
  assert.deepEqual(options(), ['acme/loja', 'acme/site'])
  await type('input[aria-label="Search repositories"]', 'LÓJ')
  await settle()
  assert.deepEqual(options(), ['acme/loja'])
  await press(search, 'ArrowDown')
  await press(search, 'Enter')
  await type('input:not([aria-label])', 'Loja nova')
  await click('Create project')
  assert.deepEqual(
    sent().map((op) => op.kind === 'create' && op.project.repos),
    [[{ fullName: 'acme/loja', branch: 'main' }]],
  )
})

test('a search that finds nothing says so', async () => {
  await openPicker()
  await type('input[aria-label="Search repositories"]', 'zzz')
  await settle()
  assert.deepEqual(options(), [])
  assert.match(body.textContent ?? '', /No repositories match “zzz”/)
})
