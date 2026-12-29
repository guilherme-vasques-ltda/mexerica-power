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
const project = (id: number, patch: Partial<ServerProject>): ServerProject => ({
  id: `00000000-0000-4000-8000-00000000000${String(id)}`,
  name: `Projeto ${String(id)}`,
  folder: `Mexerica/projeto-${String(id)}`,
  repos: [],
  instructions: '',
  visibility: 'team',
  memberIds: [],
  createdBy: 'owner',
  canEdit: true,
  revision: 1,
  ...patch,
})
const loja = project(1, {
  name: 'Loja',
  repos: [{ fullName: 'acme/loja', branch: 'main' }],
  updatedAt: '2026-12-01T10:00:00.000Z',
})
const site = project(2, {
  name: 'Site Institucional',
  repos: [
    { fullName: 'acme/site', branch: 'main' },
    { fullName: 'acme/blog', branch: 'dev' },
  ],
  visibility: 'private',
  canEdit: false,
  updatedAt: '2026-12-10T10:00:00.000Z',
})
let listed: ServerProject[] = [loja, site]
let failing = false
let categories = false
const opened: string[] = []

Object.assign(dom, {
  api: {
    mexericaProjects: async (_teamId: string, op: ProjectOperation) => {
      if (op.kind === 'capabilities')
        return {
          ok: true,
          value: {
            projects: 1,
            projectManagement: 1,
            ...(categories ? { projectCategories: 1 } : {}),
          },
        }
      if (failing) return { ok: false, status: 500, message: 'down' }
      if (op.kind === 'list') return { ok: true, value: { projects: listed } }

      return { ok: false, status: 400, message: 'unexpected' }
    },
  },
})

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
mock.module('../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { ProjectManagement } = await import('./ProjectManagement')
const { matchingProjects } = await import('./project-search')
const container = dom.document.createElement('div')
const body = dom.document.body
let root: ReturnType<typeof createRoot>

body.append(container)

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

async function render() {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<ProjectManagement teamId={team} />))
  await settle()
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  listed = [loja, site]
  failing = false
  categories = false
  opened.length = 0
})

const rows = () => [...body.querySelectorAll('li')].map((item) => item.textContent ?? '')

function button(label: string) {
  const match = [...body.querySelectorAll('button')].find((item) =>
    item.textContent?.includes(label),
  )

  assert.ok(match, `Missing ${label} in ${body.textContent}`)

  return match
}

async function search(value: string) {
  const field = body.querySelector('input[type="search"]') as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

  assert.ok(field && setter)
  await act(async () => {
    setter.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

test('every project shows, the latest change first, with who sees it and its repositories', async () => {
  await render()
  const [first, second] = rows()

  assert.match(
    first ?? '',
    /Site Institucional.*Read only.*2 repositories: acme\/site, acme\/blog.*Only me/,
  )
  assert.match(second ?? '', /Loja.*acme\/loja.*Everyone in the team/)
  assert.doesNotMatch(second ?? '', /Read only/)
})

test('opening a project goes to its page; New project to a blank one', async () => {
  await render()
  await act(async () => button('Loja').click())
  await act(async () => button('New project').click())
  assert.deepEqual(opened, [
    `/teams/team-a/projects/settings/${loja.id}`,
    '/teams/team-a/projects/settings/new',
  ])
})

test('the search finds by name or repository, without accents, and is kept for the way back', async () => {
  await render()
  await search('BLÓG')
  assert.equal(rows().length, 1)
  assert.match(rows()[0] ?? '', /Site Institucional/)
  await search('zzz')
  assert.match(body.textContent ?? '', /No project found\./)
  await search('loja')
  await act(async () => root.unmount())
  await render()
  assert.equal((body.querySelector('input[type="search"]') as HTMLInputElement).value, 'loja')
  assert.equal(rows().length, 1)
  await search('')
})

test('with no projects, it says so and offers to create one', async () => {
  listed = []
  await render()
  assert.match(body.textContent ?? '', /No projects yet\./)
  assert.equal(body.querySelector('input[type="search"]'), null)
  await act(async () => button('Create project').click())
  assert.deepEqual(opened, ['/teams/team-a/projects/settings/new'])
})

test('a list that fails to load says so and can try again', async () => {
  failing = true
  await render()
  await act(async () => new Promise((resolve) => setTimeout(resolve, 3500)))
  assert.match(body.textContent ?? '', /Could not load the projects\./)
  failing = false
  await act(async () => button('Retry').click())
  await settle()
  assert.equal(rows().length, 2)
})

test('matching keeps every word and never invents projects', () => {
  assert.deepEqual(
    matchingProjects([loja, site], 'acme site').map((item) => item.name),
    ['Site Institucional'],
  )
  assert.deepEqual(matchingProjects([], 'x'), [])
})

test('a project says how many of its repositories are off for Bots', async () => {
  listed = [{ ...loja, repos: [{ fullName: 'acme/loja', branch: 'main', useWithBots: false }] }]
  await render()
  assert.match(rows()[0] ?? '', /1 off for Agents · acme\/loja/)
})

test('categories default to all and combine with repository search', async () => {
  categories = true
  listed = [loja, { ...site, category: { name: 'Parcerias' } }]
  await render()
  const label = [...body.querySelectorAll('label')].find((item) => item.textContent === 'Category')
  const filter = dom.document.getElementById(label?.htmlFor ?? '')

  assert.equal(filter?.getAttribute('role'), 'combobox')
  assert.match(rows().join('\n'), /General.*acme\/loja/)
  assert.match(rows().join('\n'), /Parcerias.*acme\/site/)
  assert.equal(rows().length, 2)
  await act(async () => filter?.click())
  const option = [...body.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (item) => item.textContent === 'Custom',
  )

  assert.ok(option)
  await act(async () => option.click())
  assert.equal(rows().length, 1)
  await search('loja')
  assert.equal(rows().length, 0)
  await search('BLÓG')
  assert.match(rows()[0] ?? '', /Site Institucional/)
  await search('')
})
