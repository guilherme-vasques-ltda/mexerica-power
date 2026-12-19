import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ProjectOperation, ServerProject } from './contract'
import type {
  ComputerFolders,
  FolderState,
  ThisComputer,
} from '../../../shared/mexerica/project-folders'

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
const DEVICE_A = 'a'.repeat(32)
const DEVICE_B = 'b'.repeat(32)
const PATH = '/home/ana/Mexerica/loja'
const project: ServerProject = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Loja',
  folder: 'Mexerica/loja',
  repos: [
    { fullName: 'acme/site', branch: 'main' },
    { fullName: 'acme/api', branch: 'main' },
  ],
  instructions: '',
  visibility: 'team',
  memberIds: [],
  createdBy: 'owner',
  canEdit: true,
  revision: 1,
}
let folder: FolderState = 'default'
let failThis = false
const calls: ProjectOperation[] = []
const messages: string[] = []

const thisComputer = (): ThisComputer => ({
  device: DEVICE_A,
  label: 'Notebook',
  folder,
  path: folder === 'moved' ? null : PATH,
  repos: [
    { fullName: 'acme/site', state: 'ready' },
    { fullName: 'acme/api', state: 'missing' },
  ],
})

const mesa = (): ComputerFolders => ({
  device: DEVICE_B,
  label: 'Mesa',
  folder: 'moved',
  repos: [
    { fullName: 'acme/site', state: 'ready' },
    { fullName: 'acme/api', state: 'missing' },
  ],
  updatedAt: '2026-12-18T10:00:00.000Z',
})

Object.assign(dom, {
  api: {
    mexericaProjects: async (_teamId: string, op: ProjectOperation) => {
      calls.push(op)
      if (op.kind === 'thisComputer') {
        if (failThis) return { ok: false, status: 500, message: 'x' }

        return { ok: true, value: thisComputer() }
      }
      if (op.kind === 'chooseFolder') {
        folder = 'chosen'

        return { ok: true, value: thisComputer() }
      }
      if (op.kind === 'defaultFolder') {
        folder = 'default'

        return { ok: true, value: thisComputer() }
      }
      if (op.kind === 'folders')
        return {
          ok: true,
          value: {
            computers: [{ ...thisComputer(), updatedAt: '2026-12-18T10:00:00.000Z' }, mesa()],
          },
        }
      if (op.kind === 'forgetComputer') return { ok: true, value: null }

      return { ok: false, status: 400, message: 'unexpected' }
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
const { ProjectFolders } = await import('./ProjectFolders')
const container = dom.document.createElement('div')
const body = dom.document.body
let root: ReturnType<typeof createRoot>

body.append(container)

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 30)))

async function render() {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<ProjectFolders teamId={team} project={project} />))
  await settle()
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  folder = 'default'
  failThis = false
  calls.length = 0
  messages.length = 0
})

function button(label: string) {
  const match = [...body.querySelectorAll('button')].find((item) =>
    item.textContent?.includes(label),
  )

  assert.ok(match, `Missing ${label} in ${body.textContent}`)

  return match
}

test('the default folder shows the path, the tag and each repository state', async () => {
  await render()
  const text = body.textContent ?? ''

  assert.match(text, /Notebook · this computer/)
  assert.match(text, /\/home\/ana\/Mexerica\/loja/)
  assert.equal(body.querySelector(`[title="${PATH}"]`)?.textContent, PATH)
  assert.match(text, /Default folder/)
  assert.match(text, /acme\/site.*Ready/)
  assert.match(text, /acme\/api.*Not cloned here yet/)
  assert.equal(
    body.querySelector('[title="A task clones it the first time it needs it."]')?.textContent,
    'Not cloned here yet',
  )
})

test('the other computer shows once without this computer repeated and without a path', async () => {
  await render()
  const text = body.textContent ?? ''

  assert.match(text, /Mesa/)
  assert.match(text, /The folder moved there\. Fix it on that computer\./)
  assert.equal((text.match(/Notebook/g) ?? []).length, 1)
  assert.equal((text.match(/\/home\/ana\/Mexerica\/loja/g) ?? []).length, 1)
  assert.ok(body.querySelector('[aria-label="Forget Mesa"]'))
  assert.equal((text.match(/Not cloned there yet/g) ?? []).length, 1)
  assert.equal((text.match(/Not cloned here yet/g) ?? []).length, 1)
})

test('choosing a folder sends the project folder and repositories, then shows the choice', async () => {
  await render()
  await act(async () => button('Choose folder…').click())
  await settle()
  const op = calls.find((item) => item.kind === 'chooseFolder')

  assert.deepEqual(op, {
    kind: 'chooseFolder',
    projectId: project.id,
    folder: 'Mexerica/loja',
    repos: ['acme/site', 'acme/api'],
  })
  const text = body.textContent ?? ''

  assert.match(text, /Chosen folder/)
  assert.ok(button('Use the default folder'))
})

test('a moved folder shows an alert and asks to choose it again', async () => {
  folder = 'moved'
  await render()
  const text = body.textContent ?? ''
  const alert = body.querySelector('[role="alert"]')

  assert.equal(alert?.textContent, 'The folder moved. Choose it again.')
  assert.match(text, /Choose again/)
  assert.doesNotMatch(text, /Default folder|Chosen folder/)
  assert.doesNotMatch(text, /\/home\/ana\/Mexerica\/loja/)
})

test('forgetting another computer sends its device', async () => {
  await render()
  const forget = body.querySelector('[aria-label="Forget Mesa"]') as HTMLButtonElement

  assert.ok(forget)
  await act(async () => forget.click())
  await settle()
  assert.deepEqual(
    calls.find((item) => item.kind === 'forgetComputer'),
    { kind: 'forgetComputer', projectId: project.id, device: DEVICE_B },
  )
})

test('a failed read says so and Retry loads this computer again', async () => {
  failThis = true
  await render()
  await act(async () => new Promise((resolve) => setTimeout(resolve, 3500)))
  assert.match(body.textContent ?? '', /Could not read the folders on this computer\./)
  failThis = false
  await act(async () => button('Retry').click())
  await settle()
  assert.match(body.textContent ?? '', /Notebook · this computer/)
})
