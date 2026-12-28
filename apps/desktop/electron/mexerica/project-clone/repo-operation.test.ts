import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseProject, projectRequest } from '../../../src/mexerica/projects/contract.ts'
import { AccountChangedError } from '../../auth-session.ts'

import { CLONE_GENERIC_ERROR, runRepoClone } from './repo-operation.ts'

import type { RepoCloneState } from '../../../shared/mexerica/project-clone.ts'
import type { ServerProject } from '../../../src/mexerica/projects/contract.ts'
import type { SignedIn } from '../../account-request.ts'
import type { RepoCloneOperationDeps } from './repo-operation.ts'

const team = 'team'
const project: ServerProject = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Loja',
  folder: 'Mexerica/loja',
  repos: [{ fullName: 'acme/app', branch: 'main' }],
  instructions: '',
  visibility: 'team',
  memberIds: [],
  createdBy: 'owner',
  canEdit: true,
  revision: 1,
}
const account = {
  epoch: 0,
  api: 'https://example.invalid',
  userId: 'user',
  token: 'session-token',
  signal: new AbortController().signal,
} satisfies SignedIn

function server(
  projects: unknown[] = [project],
  options: { fail?: boolean } = {},
): RepoCloneOperationDeps['fetchProjects'] {
  return async () => {
    if (options.fail) throw new Error('server said secret detail')

    return { projects }
  }
}

function deps(options: Partial<RepoCloneOperationDeps> = {}) {
  const seen = {
    routes: [] as string[],
    localFolders: [] as { projectId: string; folder: string }[],
    cloneInputs: [] as { projectId: string; repos: string[]; fullName: string }[],
    looks: [] as { projectId: string; folder: string; repos: string[] }[],
  }
  const started: { report?: () => Promise<unknown> } = {}
  const base: RepoCloneOperationDeps = {
    account,
    listRoute: (id) => projectRequest(id, { kind: 'list' }).path,
    parseProject,
    fetchProjects: async (route) => {
      seen.routes.push(route)

      return await server()(route)
    },
    localFolder: async (target) => {
      seen.localFolders.push(target)

      return '/home/ana/Mexerica/loja'
    },
    startClone: async (input, ctx) => {
      seen.cloneInputs.push(input)
      started.report = ctx.report

      return { fullName: input.fullName, state: 'cloning' } satisfies RepoCloneState
    },
    look: async (target) => {
      seen.looks.push(target)

      return null
    },
    ...options,
  }

  return { base, seen, started }
}

test('uses the server repositories and folder, ignoring anything the renderer sent', async () => {
  const { base, seen, started } = deps()
  const result = await runRepoClone(
    team,
    {
      projectId: project.id,
      fullName: 'acme/app',
      folder: 'Mexerica/evil',
      repos: ['acme/evil'],
    } as never,
    base,
  )

  assert.deepEqual(result, { ok: true, value: { fullName: 'acme/app', state: 'cloning' } })
  assert.deepEqual(seen.routes, [`/teams/${team}/mexerica-projects`])
  assert.deepEqual(seen.localFolders, [{ projectId: project.id, folder: 'Mexerica/loja' }])
  assert.deepEqual(seen.cloneInputs, [
    { projectId: project.id, repos: ['acme/app'], fullName: 'acme/app' },
  ])
  await started.report?.()
  assert.deepEqual(seen.looks, [
    { projectId: project.id, folder: 'Mexerica/loja', repos: ['acme/app'] },
  ])
})

test('refuses a repository that is not in the server project', async () => {
  const { base, seen } = deps()
  const result = await runRepoClone(
    team,
    { projectId: project.id, fullName: 'acme/evil', repos: ['acme/evil'] } as never,
    base,
  )

  assert.deepEqual(result, { ok: false, status: 400, message: CLONE_GENERIC_ERROR })
  assert.deepEqual(seen.localFolders, [])
  assert.deepEqual(seen.cloneInputs, [])
})

test('a missing or failing server answer refuses with the fixed generic message', async () => {
  for (const fetchProjects of [
    server([], {}),
    server([project], { fail: true }),
    async () => ({ projects: [{ id: project.id }] }),
  ]) {
    const { base, seen } = deps({ fetchProjects })
    const result = await runRepoClone(team, { projectId: project.id, fullName: 'acme/app' }, base)

    assert.deepEqual(result, { ok: false, status: 400, message: CLONE_GENERIC_ERROR })
    assert.deepEqual(seen.localFolders, [])
    assert.deepEqual(seen.cloneInputs, [])
  }
})

test('an account that is gone is told apart from a clone that failed', async () => {
  for (const gone of [new AccountChangedError(), new Error('Not signed in')]) {
    const { base } = deps({ fetchProjects: () => Promise.reject(gone) })

    await assert.rejects(
      runRepoClone(team, { projectId: project.id, fullName: 'acme/app' }, base),
      gone,
    )
  }
})

test('a moved folder reports it without starting a clone', async () => {
  const { base, seen } = deps({ localFolder: async () => null })
  const result = await runRepoClone(team, { projectId: project.id, fullName: 'acme/app' }, base)

  assert.deepEqual(result, {
    ok: false,
    status: 409,
    message: 'The project folder moved on this computer',
  })
  assert.deepEqual(seen.cloneInputs, [])
})

test('bad ids and invalid repository names never reach the server', async () => {
  for (const op of [
    { projectId: '../x', fullName: 'acme/app' },
    { projectId: project.id, fullName: '--upload-pack=acme/app' },
    { projectId: project.id, fullName: 'acme/../app' },
  ]) {
    const { base, seen } = deps()
    const result = await runRepoClone(team, op, base)

    assert.deepEqual(result, { ok: false, status: 400, message: CLONE_GENERIC_ERROR })
    assert.deepEqual(seen.routes, [])
  }
})
