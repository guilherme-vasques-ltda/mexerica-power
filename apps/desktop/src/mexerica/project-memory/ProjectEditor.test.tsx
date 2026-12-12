// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { MemoryProject, ProjectCommand, ProjectResult, RecallMode } from './contract'
import type { ReactNode } from 'react'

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
const folders = ['/projects/Titanos', '/projects/web']
const saved: MemoryProject = {
  id: 'existing',
  revision: 'v1',
  name: 'Titanos',
  folders,
  enabled: true,
  note: 'Use Portuguese.',
  wikiId: '',
  personalId: '',
}
const source = {
  folder: folders[0],
  branch: 'main',
  files: ['AGENTS.md', 'docs/adr.md'],
  summary: 'Database decisions',
  limited: true,
}
const calls: { teamId: string; command: ProjectCommand }[] = []
const messages: string[] = []
const recall: string[] = []
let projects: MemoryProject[] = []
let closed = false

Object.assign(dom, {
  api: {
    personalRecall: async (teamId: string, id: string, recallMode: RecallMode) => {
      recall.push(teamId, id, recallMode)

      return { recallMode }
    },
    mexericaDrive: async () => ({ ok: true, value: { botStorageDocuments: false } }),
    projectMemory: async (teamId: string, command: ProjectCommand): Promise<ProjectResult> => {
      calls.push({ teamId, command })
      if (command.kind === 'pick') return { projects, picked: [...folders, folders[0]] }
      if (command.kind === 'inspect') return { projects, sources: [source] }
      if (command.kind === 'save') return { projects: [command.project] }

      return { projects }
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
const { ProjectEditor } = await import('./ProjectEditor')
const { SaveDecision } = await import('./SaveDecision')
const { PersonalRecall } = await import('../../views/memories/PersonalRecall')
const container = dom.document.createElement('div')
const body = dom.document.body
let root: ReturnType<typeof createRoot>

body.append(container)

async function mount(node: ReactNode) {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(node))
}

function close() {
  closed = true
}

const render = (project?: MemoryProject) =>
  mount(<ProjectEditor teamId={team} project={project} onClose={close} />)

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  closed = false
  projects = []
  calls.length = 0
  messages.length = 0
  recall.length = 0
})

function button(label: string) {
  const match = [...body.querySelectorAll('button')].find((item) => item.textContent === label)

  assert.ok(match, `Missing ${label} in ${body.textContent}`)

  return match
}

const click = (label: string) => act(async () => button(label).click())

async function editNote(value: string) {
  const note = body.querySelector('textarea')
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

  assert.ok(note && setter)
  await act(async () => {
    setter.call(note, value)
    note.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

function toggle() {
  const control = body.querySelector('button[role=switch]')

  assert.ok(control instanceof dom.HTMLButtonElement)

  return control
}

test('grouping multiple folders deduplicates paths and keeps memory off by default', async () => {
  await render()
  assert.equal(button('Save').disabled, true)
  await click('Add folders')
  assert.deepEqual(
    [...body.querySelectorAll('bdi')].map((item) => item.textContent),
    folders,
  )
  assert.equal(body.querySelector('input')?.value, 'Titanos')
  assert.equal(toggle().getAttribute('aria-checked'), 'false')
  await click('Save')
  assert.equal(closed, true)
  assert.deepEqual(messages, [])
  assert.deepEqual(calls, [
    { teamId: team, command: { kind: 'list' } },
    { teamId: team, command: { kind: 'pick' } },
    {
      teamId: team,
      command: {
        kind: 'save',
        project: { ...saved, id: '', revision: '', enabled: false, note: '' },
      },
    },
  ])
})

test('explicit opt-in saves the private note and selected folders for this team', async () => {
  await render()
  await click('Add folders')
  await act(async () => toggle().click())
  assert.equal(toggle().getAttribute('aria-checked'), 'true')
  await editNote(saved.note)
  await click('Save')
  assert.deepEqual(calls.at(-1), {
    teamId: team,
    command: { kind: 'save', project: { ...saved, id: '', revision: '' } },
  })
  assert.equal(closed, true)
  assert.deepEqual(messages, [])
})

test('the saved project inspects its current revision and reports partial sources', async () => {
  projects = [saved]
  await render(saved)
  await click('View sources')
  assert.deepEqual(calls.at(-1), {
    teamId: team,
    command: { kind: 'inspect', id: saved.id, revision: saved.revision },
  })
  assert.match(body.textContent, /Titanos · main \(2\)/)
  assert.match(body.textContent, /Database decisions/)
  assert.match(body.textContent, /AGENTS\.md/)
  assert.match(body.textContent, /docs\/adr\.md/)
  assert.match(body.textContent, /Some sources were skipped or unavailable/)
  assert.equal(closed, false)
})

test('the project list prevents assigning an already linked folder to a second project', async () => {
  projects = [saved]
  await render()
  await click('Add folders')
  assert.deepEqual(messages, ['This folder already belongs to another project.'])
  assert.equal(button('Save').disabled, true)
  assert.equal(closed, false)
})

async function openOptions() {
  const selector = body.querySelector('[role=combobox]')

  assert.ok(selector)
  await act(async () => {
    selector.dispatchEvent(new dom.KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }))
  })

  return (name: string) => {
    const option = [...body.querySelectorAll('[role=option]')].find((item) =>
      item.textContent.startsWith(name),
    )

    assert.ok(option instanceof dom.HTMLElement, body.textContent)

    return option
  }
}

test('saving a decision needs review, a project and a valid excerpt, preserving its source', async () => {
  projects = [saved]
  await mount(
    <SaveDecision teamId={team} sessionId="session" messageId="message" text="Unreviewed reply" />,
  )
  const open = body.querySelector('[aria-label="Save to project memory"]')

  assert.ok(open instanceof dom.HTMLButtonElement)
  await act(async () => open.click())
  assert.equal(button('Save').disabled, true)
  assert.equal(body.querySelector('textarea')?.value, 'Unreviewed reply')
  const option = await openOptions()

  await act(async () => option(saved.name).click())
  await editNote('x'.repeat(501))
  assert.equal(button('Save').disabled, true)
  await editNote('  Reviewed decision  ')
  assert.deepEqual(calls, [{ teamId: team, command: { kind: 'list' } }])
  await click('Save')
  assert.deepEqual(calls.at(-1), {
    teamId: team,
    command: {
      kind: 'remember',
      id: saved.id,
      revision: saved.revision,
      text: 'Reviewed decision',
      sessionId: 'session',
      messageId: 'message',
    },
  })
  assert.deepEqual(messages, ['Saved'])
  assert.equal(body.querySelector('textarea'), null)
})

const memory = {
  id: 'm',
  recallMode: 'off' as const,
  type: 'fact' as const,
  text: 'Use Portuguese.',
  createdAt: '',
  updatedAt: '',
  categories: [],
  groupIds: [],
  convId: null,
  userId: 'owner',
  appId: null,
}

const changeMode = (mode: RecallMode) => recall.push(mode)

test('personal recall updates a selected fact only after an explicit profile choice', async () => {
  await mount(<PersonalRecall teamId={team} memory={memory} onChange={changeMode} />)
  const option = await openOptions()

  assert.deepEqual(recall, [])
  await act(async () => option('Include in my profile').click())
  assert.deepEqual(recall, [team, memory.id, 'profile', 'profile'])
})

test('a long memory cannot be pinned or loaded automatically', async () => {
  const long = { ...memory, text: 'a'.repeat(1001) }

  await mount(<PersonalRecall teamId={team} memory={long} onChange={changeMode} />)
  const option = await openOptions()

  assert.equal(option('When relevant').getAttribute('aria-disabled'), 'true')
  assert.equal(option('Include in my profile').getAttribute('aria-disabled'), 'true')
  assert.deepEqual(recall, [])
})

test('memory rows without personal recall capability hide the control', async () => {
  const hidden = { ...memory, recallMode: undefined }

  await mount(<PersonalRecall teamId={team} memory={hidden} onChange={changeMode} />)
  assert.equal(body.querySelector('[role=combobox]'), null)
})
