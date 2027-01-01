import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { RepoCloneState } from '../../../shared/mexerica/project-clone'
import type { LocalRepo } from '../../../shared/mexerica/project-start'
import type {
  ComputerFolders,
  FolderState,
  ThisComputer,
} from '../../../shared/mexerica/project-folders'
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
let cloneResult: 'cloning' | 'ready' | 'refused' = 'cloning'
let cloneStates: RepoCloneState[] = []
let localReposList: LocalRepo[] = []
let linked: { path: string; name: string; moved: boolean } | undefined
let refuseLink: string | undefined
const cloned = new Set<string>()
const calls: (ProjectOperation | { kind: string; [key: string]: unknown })[] = []
const messages: string[] = []

const thisComputer = (): ThisComputer => ({
  device: DEVICE_A,
  label: 'Notebook',
  folder,
  path: folder === 'moved' ? null : PATH,
  repos: [
    { fullName: 'acme/site', state: 'ready' },
    {
      fullName: 'acme/api',
      state: cloned.has('acme/api') || (linked && !linked.moved) ? 'ready' : 'missing',
      ...(linked ? { linked } : {}),
    },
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
    mexericaProjects: async (
      _teamId: string,
      op: ProjectOperation | { kind: string; [key: string]: unknown },
    ) => {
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
      if (op.kind === 'locateRepo') {
        if (refuseLink) return { ok: false, status: 422, message: 'x', code: refuseLink }
        linked = { path: '/home/ana/code/api', name: 'api', moved: false }

        return { ok: true, value: thisComputer() }
      }
      if (op.kind === 'unlinkRepo') {
        linked = undefined

        return { ok: true, value: thisComputer() }
      }
      if (op.kind === 'forgetComputer') return { ok: true, value: null }
      if (op.kind === 'localRepos') return { ok: true, value: localReposList }
      if (op.kind === 'clones') return { ok: true, value: cloneStates }
      if (op.kind === 'publishLocal') {
        localReposList = localReposList.filter((repo) => repo.name !== op.name)

        return {
          ok: true,
          value: { fullName: `${op.owner as string}/${op.name as string}`, branch: 'main' },
        }
      }
      if (op.kind === 'startFromScratch')
        return {
          ok: true,
          value: {
            fullName: `${String((op.github as { owner?: string } | undefined)?.owner ?? 'acme')}/${op.repoName as string}`,
            branch: 'main',
          },
        }
      if (op.kind === 'cloneRepo') {
        const fullName = op.fullName as string

        if (cloneResult === 'refused')
          return { ok: false, status: 400, message: 'Could not clone the repository' }
        if (cloneResult === 'ready') {
          cloned.add(fullName)
          cloneStates = [{ fullName, state: 'ready' }]
        } else cloneStates = [{ fullName, state: 'cloning' }]

        return { ok: true, value: cloneStates[0] }
      }
      if (op.kind === 'cancelClone') {
        cloneStates = [{ fullName: op.fullName as string, state: 'failed', kind: 'cancelled' }]

        return { ok: true, value: true }
      }
      if (op.kind === 'update') {
        const draft = op.project as { repos: ServerProject['repos'] }

        return {
          ok: true,
          value: { ...project, repos: draft.repos, revision: project.revision + 1 },
        }
      }

      return { ok: false, status: 400, message: 'unexpected' }
    },
    atlasListGithubInstallations: async () => [
      { installationId: 7, accountLogin: 'acme', accountType: 'Organization' },
    ],
    atlasListGithubRepositories: async () => [
      { fullName: 'acme/new', defaultBranch: 'develop', archived: false },
    ],
  },
})

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
const notify = (text: string) => messages.push(text)
const closed: unknown[] = []

mock.module('../../components/ui/toast', () => ({
  toast: {
    success: notify,
    error: notify,
    close: (id: unknown) => closed.push(id),
    apiError: (title: string, _error: unknown, opts?: { fallback?: string }) =>
      messages.push(opts?.fallback ? `${title} / ${opts.fallback}` : title),
  },
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { ProjectFolders } = await import('./ProjectFolders')
const { resetProjectClonePreference } = await import('./clone/projectClonePref')
const container = dom.document.createElement('div')
const body = dom.document.body
let root: ReturnType<typeof createRoot>

body.append(container)

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 30)))

async function render() {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () =>
    root.render(<ProjectFolders teamId={team} project={project} onSaved={() => undefined} />),
  )
  await settle()
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  resetProjectClonePreference()
  folder = 'default'
  failThis = false
  cloneResult = 'cloning'
  cloneStates = []
  localReposList = []
  linked = undefined
  refuseLink = undefined
  cloned.clear()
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

async function type(selector: string, value: string) {
  const field = body.querySelector(selector)
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

  assert.ok(field && setter)
  await act(async () => {
    setter.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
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
    body.querySelector('[title="Clone it now, or a job clones it the first time it needs it."]')
      ?.textContent,
    'Not cloned here yet',
  )
  assert.ok(button('Clone now'))
  assert.ok(button('Clone by link'))
  assert.ok(body.querySelector('[role="switch"][aria-label="Git from the app"]'))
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

test('Clone now starts a clone, shows Cloning… with Stop, and Stop cancels it', async () => {
  await render()
  await act(async () => button('Clone now').click())
  await settle()
  const start = calls.find((item) => item.kind === 'cloneRepo')

  assert.deepEqual(start, {
    kind: 'cloneRepo',
    projectId: project.id,
    fullName: 'acme/api',
  })
  assert.match(body.textContent ?? '', /acme\/api.*Cloning…/)
  const stop = body.querySelector('[aria-label="Stop cloning acme/api"]') as HTMLButtonElement

  assert.ok(stop)
  await act(async () => stop.click())
  await settle()
  assert.deepEqual(
    calls.find((item) => item.kind === 'cancelClone'),
    { kind: 'cancelClone', projectId: project.id, fullName: 'acme/api' },
  )
  assert.ok(button('Clone now'))
})

test('a finished clone turns the repository to Ready', async () => {
  cloneResult = 'ready'
  await render()
  await act(async () => button('Clone now').click())
  await settle()
  assert.match(body.textContent ?? '', /acme\/api.*Ready/)
  assert.equal(cloned.has('acme/api'), true)
})

test('a failed clone shows a human message by kind and Try again retries', async () => {
  const cases = [
    [
      'auth',
      "Your GitHub account can't read this repository. Check the connection in GitHub settings.",
    ],
    ['network', "GitHub didn't answer. Check your connection and try again."],
    ['not-found', "This repository wasn't found on GitHub."],
    ['unknown', "Couldn't clone this repository. Try again."],
  ] as const

  for (const [kind, text] of cases) {
    cloneStates = [{ fullName: 'acme/api', state: 'failed', kind }]
    if (root) await act(async () => root.unmount())
    queryClient.clear()
    await render()
    assert.match(body.textContent ?? '', new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    assert.ok(body.querySelector('[role="status"][aria-live="polite"]'))
  }
  await act(async () => button('Try again').click())
  await settle()
  assert.equal(calls.filter((item) => item.kind === 'cloneRepo').length, 1)
})

test('Clone by link refuses a malformed link and says how to paste it', async () => {
  await render()
  await type('input[placeholder="github.com/owner/repo"]', 'https://gitlab.com/acme/app')
  await act(async () => button('Clone by link').click())
  await settle()
  assert.deepEqual(
    calls.filter(
      (item) => !['thisComputer', 'clones', 'folders', 'localRepos'].includes(item.kind),
    ),
    [],
  )
  assert.deepEqual(messages, ['Paste a GitHub link like github.com/owner/repo.'])
})

test('Clone by link adds a new repository with its default branch, then clones it', async () => {
  await render()
  await type('input[placeholder="github.com/owner/repo"]', 'git@github.com:acme/new.git')
  await act(async () => button('Clone by link').click())
  await settle()
  const update = calls.find((item) => item.kind === 'update')

  assert.deepEqual(update, {
    kind: 'update',
    id: project.id,
    expectedRevision: project.revision,
    project: {
      name: project.name,
      repos: [
        { fullName: 'acme/site', branch: 'main' },
        { fullName: 'acme/api', branch: 'main' },
        { fullName: 'acme/new', branch: 'develop' },
      ],
      instructions: project.instructions,
      visibility: project.visibility,
      memberIds: project.memberIds,
    },
  })
  assert.deepEqual(
    calls.find((item) => item.kind === 'cloneRepo'),
    {
      kind: 'cloneRepo',
      projectId: project.id,
      fullName: 'acme/new',
    },
  )
})

test('Clone by link for a repository already in the project only starts the clone', async () => {
  await render()
  await type('input[placeholder="github.com/owner/repo"]', 'https://github.com/acme/api.git')
  await act(async () => button('Clone by link').click())
  await settle()
  assert.equal(
    calls.some((item) => item.kind === 'update'),
    false,
  )
  assert.equal(calls.find((item) => item.kind === 'cloneRepo')?.fullName, 'acme/api')
})

test('Clone by link says why when the clone of a repository already in the project cannot start', async () => {
  cloneResult = 'refused'
  await render()
  await type('input[placeholder="github.com/owner/repo"]', 'https://github.com/acme/api.git')
  await act(async () => button('Clone by link').click())
  await settle()
  assert.deepEqual(messages, [
    "Could not add the repository to the project / Couldn't clone this repository. Try again.",
  ])
})

test('turning Git from the app off hides Clone now, Clone by link and Publish to GitHub', async () => {
  localReposList = [{ name: 'localapp', branch: 'main' }]
  await render()
  assert.ok(button('Clone now'))
  assert.ok(button('Clone by link'))
  assert.ok(button('Publish to GitHub'))
  const toggle = body.querySelector(
    '[role="switch"][aria-label="Git from the app"]',
  ) as HTMLButtonElement

  await act(async () => toggle.click())
  await settle()
  assert.equal(
    [...body.querySelectorAll('button')].some((item) => item.textContent?.includes('Clone now')),
    false,
  )
  assert.equal(
    [...body.querySelectorAll('button')].some((item) =>
      item.textContent?.includes('Clone by link'),
    ),
    false,
  )
  assert.equal(
    [...body.querySelectorAll('button')].some((item) =>
      item.textContent?.includes('Publish to GitHub'),
    ),
    false,
  )
  assert.ok(body.querySelector('[title="A job clones it the first time it needs it."]'))
})

test('local folders not on GitHub offer Publish to GitHub, private by default', async () => {
  localReposList = [{ name: 'localapp', branch: 'main' }]
  await render()
  assert.match(body.textContent ?? '', /localapp.*Not on GitHub/)
  await act(async () =>
    (body.querySelector('[aria-label="Publish localapp to GitHub"]') as HTMLButtonElement).click(),
  )
  await settle()
  const dialog = body.querySelector('[role="dialog"]')

  assert.ok(dialog)
  assert.match(dialog.textContent ?? '', /Publish to GitHub/)
  assert.match(dialog.textContent ?? '', /localapp/)
  const publish = [...dialog.querySelectorAll('button')].find(
    (item) => item.textContent === 'Publish',
  ) as HTMLButtonElement

  assert.ok(publish)
  assert.equal(publish.disabled, false)
  await act(async () => publish.click())
  await settle()
  const op = calls.find((item) => item.kind === 'publishLocal')

  assert.deepEqual(op, {
    kind: 'publishLocal',
    projectId: project.id,
    name: 'localapp',
    owner: 'acme',
    isPublic: false,
  })
  assert.deepEqual(
    calls.find(
      (item) => item.kind === 'update' && (item.project as { repos: unknown[] }).repos.length === 3,
    ),
    {
      kind: 'update',
      id: project.id,
      expectedRevision: project.revision,
      project: {
        name: project.name,
        repos: [
          { fullName: 'acme/site', branch: 'main' },
          { fullName: 'acme/api', branch: 'main' },
          { fullName: 'acme/localapp', branch: 'main' },
        ],
        instructions: project.instructions,
        visibility: project.visibility,
        memberIds: project.memberIds,
      },
    },
  )
  assert.deepEqual(messages, ['Published to GitHub'])
})

test('publishing publicly waits for I understand', async () => {
  localReposList = [{ name: 'localapp', branch: 'main' }]
  await render()
  await act(async () =>
    (body.querySelector('[aria-label="Publish localapp to GitHub"]') as HTMLButtonElement).click(),
  )
  await settle()
  const dialog = body.querySelector('[role="dialog"]') as HTMLElement
  const checkbox = (label: string) => {
    const item = [...dialog.querySelectorAll('label')].find((node) =>
      node.textContent?.includes(label),
    )

    assert.ok(item, `Missing ${label}`)

    return item as HTMLElement
  }
  const publish = () =>
    [...dialog.querySelectorAll('button')].find(
      (item) => item.textContent === 'Publish',
    ) as HTMLButtonElement

  await act(async () => checkbox('Public').click())
  await settle()
  assert.match(
    body.querySelector('[role="dialog"]')?.textContent ?? '',
    /Anyone on the internet will see this repository\./,
  )
  assert.equal(publish().disabled, true)
  await act(async () => checkbox('I understand').click())
  await settle()
  assert.equal(publish().disabled, false)
  await act(async () => publish().click())
  await settle()
  assert.equal(
    (calls.find((item) => item.kind === 'publishLocal') as { isPublic?: boolean })?.isPublic,
    true,
  )
})

const named = (label: string) =>
  body.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)

const press = async (label: string) => {
  const found = named(label)

  assert.ok(found, `Missing ${label}`)
  await act(async () => found.click())
  await settle()
}

test('a repository already on the computer is located, shows where it is, and is unlinked', async () => {
  await render()
  await press('Locate the folder of acme/api')
  assert.deepEqual(
    calls.find((item) => item.kind === 'locateRepo'),
    { kind: 'locateRepo', projectId: project.id, fullName: 'acme/api' },
  )
  const text = body.textContent ?? ''

  assert.match(text, /acme\/apiReady/)
  assert.match(text, /\/home\/ana\/code\/api/)
  assert.match(text, /Isolated copies and undo leave this folder out\./)
  assert.ok(named('Change the folder of acme/api'))
  await press('Stop using this folder for acme/api')
  assert.deepEqual(messages, ['Unlinked. The folder and its files are still on this computer.'])
  assert.doesNotMatch(body.textContent ?? '', /\/home\/ana\/code\/api/)
  assert.ok(named('Locate the folder of acme/api'))
})

test('a folder that is not the repository says so and changes nothing', async () => {
  await render()
  refuseLink = 'other_repository'
  await press('Locate the folder of acme/api')
  refuseLink = 'too_broad'
  await press('Locate the folder of acme/api')
  assert.deepEqual(messages, [
    'That folder is not acme/api. Choose the one that has this repository.',
    'Choose the folder of this repository only.',
  ])
  // What the first try said is gone once the person tries again.
  assert.deepEqual(closed, [1])
  assert.match(body.textContent ?? '', /acme\/apiNot cloned here yet/)
})

test('a linked folder that is gone asks to be located again, and another computer has no buttons', async () => {
  linked = { path: '/home/ana/code/api', name: 'api', moved: true }
  await render()
  assert.equal(
    body.querySelector('[role="alert"]')?.textContent,
    'The folder is no longer there. Locate it again.',
  )
  assert.ok(named('Locate the folder of acme/api'))
  assert.equal(
    body.querySelectorAll('button[aria-label="Change the folder of acme/site"]').length,
    1,
  )
})
