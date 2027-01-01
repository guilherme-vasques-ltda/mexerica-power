import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ProjectOperation, ServerProject } from './contract'
import type { DriveOperation } from '../drive/contract'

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
const note = {
  id: '00000000-0000-4000-8000-000000000002',
  kind: 'decision',
  text: 'The API works out the discount.',
  version: 2,
  canManage: true,
}
const calls: ProjectOperation[] = []
let listed: ServerProject[] = [saved]
/** The next save lands on the server, and its answer never comes back. */
let loseAnswer = false
let capabilities: Record<string, number> = { projects: 1 }
let startResult: { fullName: string | null; error?: { kind: string } } = {
  fullName: 'acme/loja-nova',
}
const opened: string[] = []
const driveCalls: DriveOperation[] = []
let driveStatus = 200
let driveFolders: Record<string, string[]> = {}
const made = () => ({
  ok: true,
  value: { ...saved, personalDriveFolder: 'Projetos/Loja', revision: saved.revision + 1 },
})
let folderAnswer: () => { ok: boolean; status?: number; message?: string; value?: unknown } = made
/** What the page asked of the server, past the reads every screen makes. */
const sent = () => calls.filter((op) => op.kind !== 'capabilities' && op.kind !== 'list')
const messages: string[] = []

Object.assign(dom, {
  api: {
    mexericaProjects: async (_teamId: string, op: ProjectOperation) => {
      calls.push(op)
      if (op.kind === 'capabilities') return { ok: true, value: capabilities }
      if (op.kind === 'list') return { ok: true, value: { projects: listed } }
      if (op.kind === 'notes') return { ok: true, value: { items: [note] } }
      if (op.kind === 'create') {
        const draft = op.project as {
          name: string
          repos: ServerProject['repos']
          instructions: string
          visibility: ServerProject['visibility']
          memberIds: string[]
        }

        return { ok: true, value: { ...saved, ...draft, revision: saved.revision } }
      }
      if (op.kind === 'makeDriveFolder') return folderAnswer()
      if (op.kind === 'startFromScratch')
        return {
          ok: true,
          value: startResult.error
            ? { fullName: null, branch: 'main', error: startResult.error }
            : { fullName: startResult.fullName, branch: 'main' },
        }
      if (op.kind === 'update' && op.expectedRevision !== (listed[0]?.revision ?? 0))
        return { ok: false, status: 409, message: 'The project changed elsewhere' }
      if (op.kind === 'update') {
        const [now = saved] = listed

        listed = [{ ...now, ...op.project, revision: now.revision + 1 } as ServerProject]
        if (!loseAnswer) return { ok: true, value: listed[0] }
        loseAnswer = false

        return { ok: false, status: 0, message: 'Projects unavailable' }
      }
      if ((op as { kind: string }).kind === 'thisComputer')
        return {
          ok: true,
          value: {
            device: 'a'.repeat(32),
            label: 'Mac',
            folder: 'default',
            path: '/loja',
            repos: [],
          },
        }
      if ((op as { kind: string }).kind === 'localRepos')
        return { ok: true, value: [{ name: 'panel', branch: 'main' }] }
      if ((op as { kind: string }).kind === 'publishLocal')
        return { ok: true, value: { fullName: 'acme/panel', branch: 'main' } }

      return { ok: true, value: { ...saved, revision: saved.revision + 1 } }
    },
    mexericaDrive: async (_teamId: string, op: DriveOperation) => {
      driveCalls.push(op)
      if (driveStatus !== 200) return { ok: false, status: driveStatus, message: 'unavailable' }
      if (op.kind === 'browser') return { ok: true, value: { available: true } }
      if (op.kind === 'browserDocuments') return { ok: true, value: [] }
      if (op.kind === 'browserFiles')
        return {
          ok: true,
          value: { canWrite: false, files: [], folders: driveFolders[op.folder] ?? [] },
        }
      throw new Error(`Unexpected ${op.kind}`)
    },
    atlasListGithubInstallations: async () => [
      { installationId: 1, accountLogin: 'acme', accountType: 'Organization' },
    ],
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
mock.module('../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))
/** The second line of each message, where it has one. */
const details: string[] = []

function notify(text: string, detail?: unknown) {
  messages.push(text)
  if (typeof detail === 'string') details.push(detail)
}

mock.module('../../components/ui/toast', () => ({
  toast: { success: notify, error: notify, apiError: notify },
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { ProjectPage } = await import('./ProjectPage')
const { resetProjectClonePreference } = await import('./clone/projectClonePref')
const { isProjectListPage, projectPageFilter, projectPageOf } = await import('./project-page')
const container = dom.document.createElement('div')
const body = dom.document.body
let root: ReturnType<typeof createRoot>

body.append(container)

async function render(project?: ServerProject) {
  if (project) listed = [project]
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<ProjectPage teamId={team} projectId={project?.id} />))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
}

/** Whether the page left, for Tasks here: the Projects area is off on this server. */
const left = () => opened.some((href) => href.includes('/teams/team-a'))

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  listed = [saved]
  capabilities = { projects: 1 }
  startResult = { fullName: 'acme/loja-nova' }
  driveCalls.length = 0
  driveStatus = 200
  driveFolders = {}
  folderAnswer = made
  opened.length = 0
  calls.length = 0
  messages.length = 0
  details.length = 0
  resetProjectClonePreference()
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

const NAME = 'input[maxlength="80"]'
const radio = (title: string) => {
  const match = [...body.querySelectorAll<HTMLElement>('[role="radio"]')].find((item) =>
    item.textContent?.startsWith(title),
  )

  assert.ok(match, `Missing ${title} in ${body.textContent}`)

  return match
}
const pick = (title: string) => act(async () => radio(title).click())

function categoryControl() {
  const label = [...body.querySelectorAll('label')].find((item) => item.textContent === 'Category')

  return dom.document.getElementById(label?.htmlFor ?? '')
}

async function chooseCategory(name: string) {
  const control = categoryControl()

  assert.ok(control)
  await act(async () => control.click())
  const option = [...body.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (item) => item.textContent === name,
  )

  assert.ok(option)
  await act(async () => option.click())
}

test('a new project is created with its name, and only its maker sees it by default', async () => {
  await render()
  assert.equal(categoryControl(), null)
  assert.equal(button('Create project').disabled, true)
  await type(NAME, 'Loja nova')
  await click('Create project')
  assert.deepEqual(sent(), [
    {
      kind: 'create',
      project: {
        name: 'Loja nova',
        repos: [],
        instructions: '',
        visibility: 'private',
        memberIds: [],
      },
    },
  ])
  assert.equal(left(), true)
  assert.deepEqual(messages, ['Project created'])
})

test('deleting a project says first that its open workflow runs are cancelled', async () => {
  await render(saved)
  await click('Delete project')
  assert.match(
    body.querySelector('[role="alertdialog"]')?.textContent ?? '',
    /that Agent and the jobs it opened are archived.*Other jobs and Agents stay.*Workflow runs still open are cancelled\./,
  )
  assert.deepEqual(sent(), [])
})

test('a new project accepts a custom name, but cannot save one that is blank', async () => {
  capabilities.projectCategories = 1
  await render()
  await type(NAME, 'Loja nova')
  await click('More options')
  await chooseCategory('Custom')
  assert.equal(button('Create project').disabled, true)
  await type('input[required]', 'Parcerias')
  await click('Create project')
  const operation = sent()[0]

  assert.equal(operation?.kind, 'create')
  assert.deepEqual(operation.project.category, { name: 'Parcerias' })
  assert.equal(operation.project.visibility, 'private')
})

test('General explicitly clears a saved category without changing visibility', async () => {
  capabilities.projectCategories = 1
  await render({ ...saved, category: 'development', visibility: 'private' })
  assert.match(categoryControl()?.textContent ?? '', /Development/)
  await chooseCategory('General')
  await click('Save')
  const operation = sent()[0]

  assert.equal(operation?.kind, 'update')
  assert.equal(operation.project.category, null)
  assert.equal(operation.project.visibility, 'private')
})

test('a read-only project shows the category but does not allow changing it', async () => {
  capabilities.projectCategories = 1
  await render({ ...saved, category: 'development', canEdit: false })
  assert.match(categoryControl()?.textContent ?? '', /Development/)
  assert.equal(categoryControl()?.hasAttribute('disabled'), true)
  assert.deepEqual(sent(), [])
})

const driveField = () => body.querySelector('[role="group"][aria-label="Drive folder"]')

test('the Drive folder is picked from the team folders and saved with the project', async () => {
  capabilities.projectDriveFolder = 1
  driveFolders = { '': ['Clientes'], Clientes: ['Aurora'] }
  await render(saved)
  await click('Choose folder')
  await settle()
  assert.equal(button('Use this folder').disabled, true)
  await click('Clientes')
  await settle()
  await click('Aurora')
  await settle()
  assert.match(body.textContent, /No folders here/)
  await click('Use this folder')
  assert.match(driveField()?.textContent ?? '', /Clientes\/Aurora/)
  await click('Save')
  const operation = sent()[0]

  assert.equal(operation?.kind, 'update')
  assert.equal(operation.project.driveFolder, 'Clientes/Aurora')
  assert.ok(
    driveCalls.every(
      (op) =>
        op.kind === 'browser' ||
        op.kind === 'browserDocuments' ||
        (op.kind === 'browserFiles' && op.target.scope === 'team'),
    ),
  )
})

test('a reader opens the Drive folder but cannot change it', async () => {
  capabilities.projectDriveFolder = 1
  driveFolders = { Clientes: ['Aurora'] }
  await render({ ...saved, driveFolder: 'Clientes', canEdit: false })
  assert.deepEqual(
    [...(driveField()?.querySelectorAll('button') ?? [])].map((item) => item.textContent),
    ['Open folder'],
  )
  assert.doesNotMatch(body.textContent, /renamed in Drive/)
  await click('Open folder')
  assert.deepEqual(opened, ['/teams/team-a/drive/browse%3Afolder%3AClientes'])
})

test('a renamed or emptied Drive folder says so and can be removed', async () => {
  capabilities.projectDriveFolder = 1
  await render({ ...saved, driveFolder: 'Antiga' })
  await settle()
  assert.match(driveField()?.textContent ?? '', /empty or was renamed in Drive/)
  await click('Remove')
  assert.ok(button('Choose folder'))
  await click('Save')
  const operation = sent()[0]

  assert.equal(operation?.kind, 'update')
  assert.equal(operation.project.driveFolder, null)
})

const withFolders = () =>
  Object.assign(capabilities, { projectDriveFolder: 1, projectOwnFolder: 1 })
const kinds = () => sent().map((op) => op.kind)
const driveButtons = () =>
  [...(driveField()?.querySelectorAll('button') ?? [])].map((item) => item.textContent)

test('a new project gets its folder in the Drive of who sees it', async () => {
  withFolders()
  await render()
  await settle()
  await type(NAME, 'Feira/Bairro')
  await click('More options')
  await settle()
  assert.match(
    driveField()?.textContent ?? '',
    /Only you open it\..*My Drive\/Projects\/Feira-Bairro/,
  )
  await pick('Everyone in the team')
  assert.match(
    driveField()?.textContent ?? '',
    /Everyone in the team opens it\..*Team Drive\/Projects/,
  )
  await pick('People I choose')
  assert.match(driveField()?.textContent ?? '', /gets none of its own/)
  assert.deepEqual(driveButtons(), ['Choose folder'])
  await pick('Only me')
  await click('Create project')
  await settle()
  assert.deepEqual(kinds(), ['create', 'makeDriveFolder'])
  assert.deepEqual(messages, ['Project created'])
})

test('no folder is made for a project that wants none, or for chosen people', async () => {
  withFolders()
  await render()
  await settle()
  await type(NAME, 'Feira')
  await click('More options')
  await settle()
  await click('No folder')
  assert.match(driveField()?.textContent ?? '', /starts without a folder/)
  await click('Create project')
  await settle()
  assert.deepEqual(kinds(), ['create'])
})

test('a project whose folder failed is there all the same, and says so', async () => {
  withFolders()
  folderAnswer = () => ({ ok: false, status: 409, message: 'storage_folder_limit' })
  await render()
  await settle()
  await type(NAME, 'Feira')
  await click('Create project')
  await settle()
  assert.deepEqual(kinds(), ['create', 'makeDriveFolder'])
  assert.deepEqual(messages, [
    'Project created',
    'The project was created, but its folder in Drive was not.',
  ])
})

test('a folder of its own opens in the person’s Drive, and an empty one is not missing', async () => {
  withFolders()
  driveFolders = { Projetos: ['Loja'] }
  await render({ ...saved, visibility: 'private', personalDriveFolder: 'Projetos/Loja' })
  await settle()
  assert.match(
    driveField()?.textContent ?? '',
    /Only you open this folder\.My Drive\/Projetos\/Loja/,
  )
  // Just made, it is empty and in its place: nothing is wrong with it.
  assert.doesNotMatch(body.textContent, /renamed in Drive/)
  assert.deepEqual(driveButtons(), ['Open folder', 'Change'])
  await click('Open folder')
  assert.match(
    decodeURIComponent(opened[0] ?? ''),
    /link:\["personal","owner","Projetos\/Loja",null\]/,
  )
})

test('a team folder of a project closed since says who opens it and offers another', async () => {
  withFolders()
  driveFolders = { '': ['Marca'] }
  await render({ ...saved, visibility: 'private', driveFolder: 'Marca' })
  await settle()
  assert.match(driveField()?.textContent ?? '', /even people who do not see the project/)
  await click('Create one only I open')
  await settle()
  assert.deepEqual(kinds(), ['makeDriveFolder'])
})

test('the Drive folder stays hidden on an older server or without Drive access', async () => {
  await render({ ...saved, driveFolder: 'Clientes' })
  assert.equal(driveField(), null)
  assert.deepEqual(driveCalls, [])
  await act(async () => root.unmount())
  queryClient.clear()
  capabilities.projectDriveFolder = 1
  driveStatus = 403
  await render({ ...saved, driveFolder: 'Clientes' })
  assert.equal(driveField(), null)
  assert.ok(driveCalls.every((op) => op.kind === 'browser'))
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
  assert.equal(left(), false)
})

test('someone who cannot change it reads it only', async () => {
  await render({ ...saved, canEdit: false })
  assert.equal(
    [...body.querySelectorAll('button')].some((item) => item.textContent === 'Save'),
    false,
  )
  assert.equal(body.querySelector('fieldset')?.disabled, true)
  await click('Close')
  assert.equal(left(), true)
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
  await pick('With code')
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
  await type(NAME, 'Loja nova')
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

test('the page sits under Projects, with a way back, and Cancel leaves it for Tasks', async () => {
  await render()
  assert.match(body.querySelector('nav')?.textContent ?? '', /Jobs.*New project/)
  await click('Cancel')
  assert.deepEqual(opened, ['/teams/team-a/agent'])
})

test('with the Projects area on, leaving goes back to Projects', async () => {
  capabilities = { projects: 1, projectsArea: 1 }
  await render(saved)
  assert.match(body.querySelector('nav')?.textContent ?? '', /Projects.*Loja/)
  await click('Projects')
  assert.deepEqual(opened, ['/teams/team-a/projects'])
})

test('the address of a project that is gone says so', async () => {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<ProjectPage teamId={team} projectId="gone" />))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
  assert.match(body.textContent ?? '', /This project is no longer available\./)
})

test("a project page has its own address under Projects, apart from a project's work", () => {
  assert.equal(projectPageFilter(), 'settings/new')
  assert.equal(projectPageFilter('p1'), 'settings/p1')
  assert.deepEqual(projectPageOf('settings/new'), {})
  assert.deepEqual(projectPageOf('settings/p1'), { projectId: 'p1' })
  for (const work of [undefined, '', 'p1', 'p1/group', 'settings'])
    assert.equal(projectPageOf(work), null)
})

test('with the management list on, a new project opens itself and leaving goes to the list', async () => {
  capabilities = { projects: 1, projectManagement: 1, projectsArea: 1 }
  await render()
  assert.match(body.querySelector('nav')?.textContent ?? '', /Projects.*New project/)
  await type(NAME, 'Loja nova')
  await click('Create project')
  assert.deepEqual(opened, [`/teams/team-a/projects/${saved.id}`])
  await act(async () => root.unmount())
  opened.length = 0
  await render(saved)
  await click('Cancel')
  assert.deepEqual(opened, ['/teams/team-a/projects/settings'])
})

test('the management list has its own address, apart from a project page', () => {
  assert.equal(isProjectListPage('settings'), true)
  for (const other of [undefined, '', 'settings/new', 'settings/p1', 'p1'])
    assert.equal(isProjectListPage(other), false)
})

test('a repository is turned off for Bots and stays linked, only where the server keeps the choice', async () => {
  await render(saved)
  assert.equal(body.querySelector('[aria-label="Use acme/loja with Agents"]'), null)
  await act(async () => root.unmount())
  queryClient.clear()
  capabilities = { projects: 1, reposForBots: 1 }
  await render(saved)
  const toggle = body.querySelector('[aria-label="Use acme/loja with Agents"]') as HTMLElement

  assert.equal(toggle.getAttribute('aria-checked'), 'true')
  await act(async () => toggle.click())
  assert.match(body.textContent ?? '', /does not block files or accounts/)
  await click('Save')
  assert.deepEqual(
    sent().map((op) => op.kind === 'update' && op.project.repos),
    [[{ fullName: 'acme/loja', branch: 'main', useWithBots: false }]],
  )
})

test('someone who reads only sees the choice without changing it', async () => {
  capabilities = { projects: 1, reposForBots: 1 }
  await render({ ...saved, canEdit: false, repos: [{ ...saved.repos[0]!, useWithBots: false }] })
  const toggle = body.querySelector('[aria-label="Use acme/loja with Agents"]') as HTMLButtonElement

  assert.equal(toggle.getAttribute('aria-checked'), 'false')
  assert.equal(toggle.disabled, true)
})

test('a list refreshed while the page is open never lends its revision to the old draft', async () => {
  capabilities = { projects: 1, reposForBots: 1 }
  await render(saved)
  listed = [{ ...saved, revision: 5, repos: [{ ...saved.repos[0]!, useWithBots: false }] }]
  await act(async () => queryClient.invalidateQueries())
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
  await type('input', 'Loja 2')
  await click('Save')
  assert.deepEqual(
    sent().map((op) => op.kind === 'update' && op.expectedRevision),
    [4],
  )
  assert.deepEqual(messages, [
    'Someone else changed this project. Open it again to see the changes before saving.',
  ])
  assert.equal(left(), false)
})

const updates = () =>
  calls.flatMap((op) => (op.kind === 'update' ? [[op.expectedRevision, op.project] as const] : []))
const CHANGED = 'Someone else changed this project. Open it again to see the changes before saving.'

async function cloneByLink(link: string) {
  await type('input[placeholder="github.com/owner/repo"]', link)
  await click('Clone by link')
  await settle()
}

/** A colleague's save, straight on the server; this page learns of it only when its list refreshes. */
async function theirs(refreshed: boolean) {
  const [now = saved] = listed

  listed = [{ ...now, revision: now.revision + 1, instructions: 'Theirs.' }]
  if (refreshed) await act(async () => queryClient.invalidateQueries())
  await settle()
}

test('text typed before a repository is cloned by link is still saved, with the new repository', async () => {
  capabilities = { projects: 1, projectFolders: 1 }
  await render({ ...saved, repos: [...saved.repos, { fullName: 'acme/old', branch: 'main' }] })
  await type('textarea', 'Use pnpm and read the wiki.')
  await type('input[aria-label="Branch of acme/loja"]', 'next')
  await act(async () =>
    body.querySelector<HTMLElement>('button[aria-label="Remove acme/old"]')?.click(),
  )
  await cloneByLink('github.com/acme/site')
  await click('Save')
  const [, [revision, draft] = []] = updates()

  assert.equal(revision, 5)
  assert.equal(draft?.instructions, 'Use pnpm and read the wiki.')
  assert.deepEqual(draft?.repos, [
    { fullName: 'acme/loja', branch: 'next' },
    { fullName: 'acme/site', branch: 'dev' },
  ])
  assert.equal(left(), true)
})

test('text typed before a folder is published to GitHub is still saved, with the new repository', async () => {
  capabilities = { projects: 1, projectFolders: 1 }
  await render(saved)
  await type('textarea', 'Use pnpm and read the wiki.')
  await act(async () =>
    body.querySelector<HTMLElement>('button[aria-label="Publish panel to GitHub"]')?.click(),
  )
  await settle()
  await click('Publish')
  await settle()
  await click('Save')
  const [, [revision, draft] = []] = updates()

  assert.equal(revision, 5)
  assert.equal(draft?.instructions, 'Use pnpm and read the wiki.')
  assert.deepEqual(draft?.repos, [...saved.repos, { fullName: 'acme/panel', branch: 'main' }])
  assert.equal(left(), true)
})

for (const [when, before, refreshed, revisions] of [
  ['before the clone, unknown to this page', true, false, [4, 4]],
  ['before the clone, in a refreshed list', true, true, [5, 4]],
  ['after the clone, unknown to this page', false, false, [4, 5]],
  ['after the clone, in a refreshed list', false, true, [4, 5]],
] as const)
  test(`a change someone else saved ${when}, is never written over`, async () => {
    capabilities = { projects: 1, projectFolders: 1 }
    await render(saved)
    await type('textarea', 'Mine.')
    if (before) await theirs(refreshed)
    await cloneByLink('github.com/acme/site')
    if (!before) await theirs(refreshed)
    await click('Save')
    await settle()
    assert.deepEqual(
      updates().map(([revision]) => revision),
      revisions,
    )
    assert.equal(messages.at(-1), CHANGED)
    assert.equal(listed[0]?.instructions, 'Theirs.')
    assert.equal(left(), false)
  })

test('a save whose answer was lost says so, and counts as saved when it is sent again', async () => {
  await render(saved)
  await type('textarea', 'Use pnpm and read the wiki.')
  loseAnswer = true
  await click('Save')
  assert.deepEqual(messages, ['Could not save the project'])
  assert.equal(left(), false)
  await click('Save')
  await settle()
  assert.deepEqual(messages, ['Could not save the project', 'Project saved'])
  assert.equal(left(), true)
})

test('a save whose answer was lost, then changed by someone else, is still refused', async () => {
  await render(saved)
  await type('textarea', 'Mine.')
  loseAnswer = true
  await click('Save')
  await theirs(false)
  await click('Save')
  await settle()
  assert.deepEqual(messages, ['Could not save the project', CHANGED])
  assert.equal(listed[0]?.instructions, 'Theirs.')
  assert.equal(left(), false)
})

test('a draft a clone takes past 20 repositories says why it cannot be saved', async () => {
  capabilities = { projects: 1, projectFolders: 1 }
  const nineteen = Array.from({ length: 19 }, (_, i) => ({
    fullName: `acme/r${String(i)}`,
    branch: 'main',
  }))

  await render({ ...saved, repos: nineteen })
  await act(async () =>
    body.querySelector<HTMLElement>('button[aria-label="Link a GitHub repository"]')?.click(),
  )
  await settle()
  await act(async () =>
    [...body.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((item) => item.textContent === 'acme/loja')
      ?.click(),
  )
  await cloneByLink('github.com/acme/site')
  await click('Save')
  assert.deepEqual(messages, ['This project already has 20 repositories.'])
  assert.equal(updates().length, 1)
  await act(async () =>
    body.querySelector<HTMLElement>('button[aria-label="Remove acme/r0"]')?.click(),
  )
  await click('Save')
  assert.equal(updates()[1]?.[0], 5)
  assert.equal(listed[0]?.repos.length, 20)
  assert.equal(left(), true)
})

const NOTE = 'textarea[aria-label="New note"]'
const EDITED = 'textarea[aria-label="Edit note"]'
const written = (field: string) => body.querySelector<HTMLTextAreaElement>(field)?.value
const NOT_SAVED = 'What you wrote in this new note is not saved.'

async function withNotes(project = saved) {
  capabilities = { projects: 1, projectNotes: 1 }
  await render(project)
  await settle()
}

test('saving the project keeps the page open for a note not saved yet, as often as it is saved', async () => {
  await withNotes()
  await type(NOTE, 'A decision worth keeping')
  for (const name of ['Loja 2', 'Loja 3']) {
    await type('input', name)
    await click('Save')
    await settle()
    assert.equal(left(), false)
    assert.equal(written(NOTE), 'A decision worth keeping')
    assert.equal(dom.document.activeElement, body.querySelector(NOTE))
    assert.equal(listed[0]?.name, name)
  }
  assert.deepEqual(messages, ['Project saved', 'Project saved'])
  assert.deepEqual(details, [NOT_SAVED, NOT_SAVED])
  await type(NOTE, ' ')
  await click('Save')
  await settle()
  assert.equal(left(), true)
  assert.deepEqual(details, [NOT_SAVED, NOT_SAVED])
  assert.deepEqual(
    updates().map(([revision]) => revision),
    [4, 5, 6],
  )
  assert.equal(
    calls.some((op) => op.kind === 'addNote'),
    false,
  )
})

test('once the project is saved and only the note is left, the way out says Close', async () => {
  await withNotes()
  await type(NOTE, 'Half a decision')
  await click('Save')
  await settle()
  await type('input', 'Loja 2')
  assert.ok(button('Cancel'))
  await click('Save')
  await settle()
  assert.equal(left(), false)
  await click('Close')
  assert.equal(left(), true)
  assert.equal(
    calls.some((op) => op.kind === 'addNote'),
    false,
  )
})

test('a note typed while the project is being saved is not lost either', async () => {
  await withNotes()
  await act(async () => {
    button('Save').click()
    const field = body.querySelector<HTMLTextAreaElement>(NOTE)

    assert.ok(field)
    Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set?.call(
      field,
      'Just in time',
    )
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
  await settle()
  assert.equal(left(), false)
  assert.equal(written(NOTE), 'Just in time')
})

test('a note opened to be edited keeps the page open only once it was changed', async () => {
  await withNotes()
  await act(async () => body.querySelector<HTMLElement>('button[aria-label="Edit"]')?.click())
  await type(EDITED, 'The API works out the discount, and rounds it.')
  await click('Save')
  await settle()
  assert.equal(left(), false)
  assert.deepEqual(details, ['This note has changes that are not saved yet.'])
  await type(EDITED, note.text)
  await click('Save')
  await settle()
  assert.equal(left(), true)
  assert.equal(details.length, 1)
})

test('a note left behind the forgotten ones comes back with the cursor in it', async () => {
  await withNotes()
  await type(NOTE, 'Half a decision')
  await act(async () => body.querySelector<HTMLElement>('[aria-label="Show"]')?.click())
  await act(async () =>
    [...body.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((item) => item.textContent === 'Forgotten')
      ?.click(),
  )
  assert.equal(body.querySelector(NOTE), null)
  await click('Save')
  await settle()
  assert.equal(left(), false)
  assert.equal(written(NOTE), 'Half a decision')
  assert.equal(dom.document.activeElement, body.querySelector(NOTE))
})

test('someone who only reads the project closes its page as before', async () => {
  await withNotes({ ...saved, canEdit: false })
  await type(NOTE, 'Half a decision')
  assert.equal(
    [...body.querySelectorAll('button')].some((item) => item.textContent === 'Save'),
    false,
  )
  await click('Close')
  assert.equal(left(), true)
  assert.deepEqual(messages, [])
})

test('a saved project lists its sections on top only where the server has more than the form', async () => {
  await render(saved)
  assert.equal(body.querySelector('nav[aria-label="Project sections"]'), null)
  await act(async () => root.unmount())
  queryClient.clear()
  capabilities = { projects: 1, projectManagement: 1, projectFolders: 1 }
  await render(saved)
  const nav = body.querySelector('nav[aria-label="Project sections"]')

  assert.deepEqual(
    [...(nav?.querySelectorAll('button') ?? [])].map((item) => item.textContent),
    ['General', 'Repositories', 'Folders'],
  )
  assert.ok(body.querySelector('#project-section-general'))
  assert.ok(body.querySelector('#project-section-repositories'))
  assert.ok(body.querySelector('section#project-section-folders'))
})

test('a new project has no sections yet', async () => {
  capabilities = { projects: 1, projectManagement: 1, projectFolders: 1 }
  await render()
  assert.equal(body.querySelector('nav[aria-label="Project sections"]'), null)
  assert.equal(body.querySelector('section#project-section-folders'), null)
})

function checkbox(label: string) {
  const item = [...body.querySelectorAll('label')].find((node) => node.textContent?.includes(label))

  assert.ok(item, `Missing ${label} in ${body.textContent}`)

  return item as HTMLElement
}

test('Start from scratch creates the folder and a private GitHub repository by default', async () => {
  await render()
  await pick('With code')
  await type(NAME, 'Loja nova')
  await act(async () => checkbox('Start from scratch').click())
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
  assert.equal(
    (body.querySelector('input[aria-label="Repository name"]') as HTMLInputElement).value,
    'loja-nova',
  )
  const privateBox = checkbox('Create a repository on GitHub').querySelector(
    'input[type="checkbox"]',
  ) as HTMLInputElement

  assert.equal(privateBox.checked, true)
  assert.match(body.textContent ?? '', /It stays private unless you choose Public\./)
  await click('Create project')
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
  const start = calls.find((op) => op.kind === 'startFromScratch')

  assert.deepEqual(start, {
    kind: 'startFromScratch',
    projectId: saved.id,
    repoName: 'loja-nova',
    github: { owner: 'acme', isPublic: false },
  })
  const update = calls.find((op) => op.kind === 'update')

  assert.deepEqual(update, {
    kind: 'update',
    id: saved.id,
    expectedRevision: saved.revision,
    project: {
      name: 'Loja nova',
      repos: [{ fullName: 'acme/loja-nova', branch: 'main' }],
      instructions: '',
      visibility: 'private',
      memberIds: [],
    },
  })
  assert.equal(left(), true)
  assert.deepEqual(messages, ['Project created'])
})

test('a public repository needs the second confirmation', async () => {
  await render()
  await pick('With code')
  await type(NAME, 'Loja nova')
  await act(async () => checkbox('Start from scratch').click())
  await act(async () => checkbox('Public').click())
  await settle()
  assert.match(body.textContent ?? '', /Anyone on the internet will see this repository\./)
  assert.equal(button('Create project').disabled, true)
  const createBox = checkbox('Create a repository on GitHub').querySelector(
    'input[type="checkbox"]',
  ) as HTMLInputElement

  assert.equal(createBox.checked, true)
  await act(async () => checkbox('I understand').click())
  assert.equal(button('Create project').disabled, false)
  await click('Create project')
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
  const start = calls.find((op) => op.kind === 'startFromScratch') as
    { github?: { isPublic?: boolean } } | undefined

  assert.equal(start?.github?.isPublic, true)
})

test('a GitHub failure keeps the project and says the folder is ready', async () => {
  startResult = { fullName: null, error: { kind: 'auth' } }
  await render()
  await pick('With code')
  await type(NAME, 'Loja nova')
  await act(async () => checkbox('Start from scratch').click())
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
  await click('Create project')
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
  assert.equal(
    calls.some((op) => op.kind === 'update'),
    false,
  )
  assert.match(
    messages[0] ?? '',
    /The folder is ready on this computer\. Your GitHub account can't create repositories here\./,
  )
  assert.equal(left(), true)
})

test('Git from the app off hides Start from scratch', async () => {
  dom.localStorage.setItem('mexerica.projectClone', '0')
  await render()
  await pick('With code')
  assert.doesNotMatch(body.textContent ?? '', /Start from scratch/)
})

const CODE_WORDS = /reposit|github|\bcode\b|scratch|clone|branch|commit/i

/** What the page says outside the two cards that choose the kind. */
function outsideCards() {
  const copy = body.cloneNode(true) as unknown as HTMLElement

  copy.querySelector('[role="radiogroup"][aria-label="Project type"]')?.remove()

  return copy.textContent ?? ''
}

test('a new project starts as Simple, with its name focused and no word about code', async () => {
  capabilities = { projects: 1, projectCategories: 1, projectDriveFolder: 1 }
  await render()
  await settle()
  assert.equal(radio('Simple').getAttribute('aria-checked'), 'true')
  assert.equal(radio('With code').getAttribute('aria-checked'), 'false')
  assert.equal(dom.document.activeElement, body.querySelector(NAME))
  assert.match(body.textContent, /What do Agents need to know\? \(optional\)/)
  assert.equal(body.querySelector('textarea')?.placeholder, 'Goal, deadline, what to avoid')
  assert.equal(categoryControl(), null)
  assert.equal(driveField(), null)
  await click('More options')
  await settle()
  assert.ok(categoryControl())
  assert.ok(driveField())
  assert.doesNotMatch(outsideCards(), CODE_WORDS)
})

test('More options is not offered where the server has nothing to put in it', async () => {
  await render()
  assert.doesNotMatch(body.textContent, /More options/)
})

test('switching kinds keeps what was typed, and a Simple project sends no repository', async () => {
  capabilities = { projects: 1, reposForBots: 1 }
  await openPicker()
  await press(body.querySelector('input[aria-label="Search repositories"]')!, 'ArrowDown')
  await press(body.querySelector('input[aria-label="Search repositories"]')!, 'Enter')
  await act(async () => checkbox('Start from scratch').click())
  await type(NAME, 'Loja nova')
  await type('textarea', 'Sem pressa.')
  await pick('Simple')
  assert.equal(body.querySelector('[aria-label="Link a GitHub repository"]'), null)
  assert.doesNotMatch(outsideCards(), CODE_WORDS)
  await pick('With code')
  assert.ok(body.querySelector('[aria-label="Use acme/loja with Agents"]'))
  assert.equal(body.querySelector<HTMLInputElement>(NAME)?.value, 'Loja nova')
  assert.equal(body.querySelector('textarea')?.value, 'Sem pressa.')
  assert.equal(
    body.querySelector<HTMLInputElement>('input[aria-label="Repository name"]')?.value,
    'loja-nova',
  )
  await pick('Simple')
  await click('Create project')
  await settle()
  assert.deepEqual(sent(), [
    {
      kind: 'create',
      project: {
        name: 'Loja nova',
        repos: [],
        instructions: 'Sem pressa.',
        visibility: 'private',
        memberIds: [],
      },
    },
  ])
})

test('who sees a new project is a choice of three, each saying what it gives', async () => {
  await render()
  assert.equal(radio('Only me').getAttribute('aria-checked'), 'true')
  assert.match(radio('Only me').textContent ?? '', /Only you see the project\./)
  assert.match(radio('People I choose').textContent ?? '', /people you select see the project\./)
  assert.match(radio('Everyone in the team').textContent ?? '', /Everyone in the team sees/)
  await pick('People I choose')
  await act(async () => checkbox('Bia').click())
  await type(NAME, 'Loja nova')
  await click('Create project')
  const operation = sent()[0]

  assert.equal(operation?.kind, 'create')
  assert.equal(operation.project.visibility, 'members')
  assert.deepEqual(operation.project.memberIds, ['bia'])
})

test('a new project opens itself where the server has the Projects area', async () => {
  capabilities = { projects: 1, projectsArea: 1 }
  await render()
  await settle()
  await type(NAME, 'Loja nova')
  await click('Create project')
  await settle()
  assert.deepEqual(opened, [`/teams/team-a/projects/${saved.id}`])
})

test('a saved project keeps its page as it was, with no kind to choose', async () => {
  await render(saved)
  assert.equal(body.querySelector('[role="radiogroup"]'), null)
  assert.match(body.textContent, /get its repositories/)
  assert.ok(body.querySelector('[aria-label="Who sees it"]'))
})
