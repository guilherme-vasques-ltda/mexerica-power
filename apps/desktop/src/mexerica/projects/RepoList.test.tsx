import assert from 'node:assert/strict'

import { notifyManager, onlineManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ProjectRepo } from './contract'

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
mock.module('./queries', () => ({ useReposForBotsEnabled: () => false }))

const refusal = (code: string) =>
  Promise.reject(new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: code, code })}`))
const repo = (fullName: string) => Promise.resolve([{ fullName, defaultBranch: 'main' }])
let installations: () => Promise<unknown>
let repositories: (installationId: number) => Promise<unknown>

Object.assign(dom, {
  api: {
    atlasListGithubInstallations: () => installations(),
    atlasListGithubRepositories: (_team: string, id: number) => repositories(id),
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { PROJECT_LIMITS } = await import('./contract')
const { RepoList } = await import('./RepoList')

// As the app's provider does: a paused read runs again once the network is back.
queryClient.mount()

const FAILED = "Couldn't load from GitHub"
const NONE = 'No more repositories. Connect GitHub in Settings to see more.'
const one = () => Promise.resolve([{ installationId: 1 }])
const two = () => Promise.resolve([{ installationId: 1 }, { installationId: 2 }])
let unmount = () => Promise.resolve()
const settle = (ms = 20) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)))

async function open(repos: ProjectRepo[] = [], editable = true) {
  const box = dom.document.createElement('div')
  const root = createRoot(box as unknown as HTMLElement)

  dom.document.body.append(box)
  unmount = () => act(async () => root.unmount())
  await act(async () =>
    root.render(<RepoList teamId="t" editable={editable} repos={repos} onChange={() => {}} />),
  )
  await settle()

  return {
    alert: () => box.querySelector('[role="alert"]')?.textContent ?? '',
    picker: () => box.querySelector('[aria-label="Link a GitHub repository"]'),
    retry: async () => {
      await act(async () =>
        (box.querySelector('[role="alert"] button') as unknown as HTMLElement).click(),
      )
      await settle()
    },
  }
}

afterEach(async () => {
  await unmount()
  queryClient.clear()
  onlineManager.setOnline(true)
})

test('GitHub that could not be read is said, and Retry brings its repositories', async () => {
  installations = one
  for (const broken of ['installations', 'repositories']) {
    repositories = () => (broken === 'repositories' ? refusal('github_api_error') : repo('acme/a'))
    if (broken === 'installations') installations = () => refusal('internal_error')
    const list = await open()

    assert.match(list.alert(), new RegExp(FAILED))
    assert.equal(list.picker(), null)
    installations = one
    repositories = () => repo('acme/a')
    await list.retry()
    assert.equal(list.alert(), '')
    assert.equal(list.picker()?.textContent, 'Link a GitHub repository')
    await unmount()
    queryClient.clear()
  }
})

test('one GitHub account that fails leaves the others to pick from', async () => {
  installations = two
  repositories = (id) => (id === 1 ? repo('acme/a') : refusal('github_api_error'))
  const list = await open()

  assert.match(list.alert(), new RegExp(FAILED))
  assert.equal(list.picker()?.textContent, 'Link a GitHub repository')
})

test('GitHub not connected, or that Retry would not bring, still points at Settings', async () => {
  installations = () => Promise.resolve([])
  assert.equal((await open()).picker()?.textContent, NONE)
  installations = one
  for (const code of ['github_installation_not_found', 'github_installation_access_denied']) {
    await unmount()
    queryClient.clear()
    repositories = () => refusal(code)
    const list = await open()

    assert.equal(list.picker()?.textContent, NONE)
    assert.equal(list.alert(), '')
  }
})

test('offline says so instead of an empty GitHub, and loads once the network is back', async () => {
  onlineManager.setOnline(false)
  installations = one
  repositories = () => repo('acme/a')
  const list = await open()

  assert.match(list.alert(), new RegExp(FAILED))
  assert.equal(list.picker(), null)
  await act(async () => onlineManager.setOnline(true))
  await settle()
  assert.equal(list.alert(), '')
  assert.equal(list.picker()?.textContent, 'Link a GitHub repository')
})

test('a list already loaded stays to pick from when a later read fails', async () => {
  installations = one
  repositories = () => repo('acme/a')
  const list = await open()

  installations = () => refusal('internal_error')
  await act(async () => void queryClient.invalidateQueries())
  await settle()
  assert.equal(list.picker()?.textContent, 'Link a GitHub repository')
  assert.match(list.alert(), new RegExp(FAILED))
})

test('who only reads the project, or has it full, sees neither the list nor its failure', async () => {
  const full = Array.from({ length: PROJECT_LIMITS.repos }, (_, i) => ({
    fullName: `acme/r${String(i)}`,
    branch: 'main',
  }))

  repositories = () => repo('acme/a')
  for (const answer of [() => refusal('internal_error'), one]) {
    installations = answer
    await open()
    // The answer above is still in memory.
    for (const [repos, editable] of [[[], false] as const, [full, true] as const]) {
      await unmount()
      const list = await open([...repos], editable)

      assert.equal(list.alert(), '')
      assert.equal(list.picker(), null)
    }
    await unmount()
    queryClient.clear()
  }
})
