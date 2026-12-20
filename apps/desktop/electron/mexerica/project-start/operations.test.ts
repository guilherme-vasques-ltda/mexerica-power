/* eslint-disable sonarjs/no-os-command-from-path */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'

import { FOLDER_MOVED } from '../../../shared/mexerica/project-folders.ts'

import { LOCAL_GENERIC_ERROR, runLocalStart } from './operations.ts'

import type { SignedIn } from '../../account-request.ts'
import type { LocalProject, LocalStartDeps } from './operations.ts'
import type { TestContext } from 'node:test'

let home = ''
let originalHome: string | undefined

before(async () => {
  originalHome = process.env.HOME
  home = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-start-ops-home-')))
  await writeFile(
    path.join(home, '.gitconfig'),
    '[user]\n\tname = Ops Test\n\temail = ops-test@example.invalid\n',
  )
  process.env.HOME = home
})

after(async () => {
  if (originalHome === undefined) delete process.env.HOME
  else process.env.HOME = originalHome
  if (home) await rm(home, { recursive: true, force: true })
})

const account = {
  epoch: 0,
  api: 'https://example.invalid',
  userId: 'user',
  token: 'session-token',
  signal: new AbortController().signal,
} satisfies SignedIn
const id = '00000000-0000-4000-8000-000000000001'
const project = (): LocalProject => ({
  id,
  name: 'Loja do Servidor',
  folder: 'Mexerica/loja',
  repos: [{ fullName: 'acme/site' }],
})
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()

async function workspace(t: TestContext) {
  const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-start-ops-')))
  const root = path.join(temp, 'projects', 'loja')

  t.after(() => rm(temp, { recursive: true, force: true }))

  return { temp, root }
}

function deps(root: string | null, seen: unknown[] = []): LocalStartDeps {
  return {
    account,
    listRoute: (teamId) => {
      seen.push(['route', teamId])

      return `/teams/${teamId}/mexerica-projects`
    },
    parseProject: (value) => value as LocalProject | null,
    fetchProjects: async () => ({ projects: [project()] }),
    localFolder: async (target) => {
      seen.push(['folder', target])

      return root
    },
    look: async (target) => {
      seen.push(['look', target])
    },
  }
}

test('reads the project from the server and ignores folder, repos and name from the screen', async (t) => {
  const { root } = await workspace(t)
  const seen: unknown[] = []
  const result = await runLocalStart(
    'team',
    {
      kind: 'startFromScratch',
      projectId: id,
      repoName: 'app',
      folder: '/elsewhere',
      repos: ['evil/repo'],
      name: 'Evil',
    } as never,
    deps(root, seen),
  )

  assert.deepEqual(result, { ok: true, value: { fullName: null, branch: 'main' } })
  assert.equal(await readFile(path.join(root, 'app', 'README.md'), 'utf8'), '# Loja do Servidor\n')
  assert.deepEqual(seen, [
    ['route', 'team'],
    ['folder', { projectId: id, folder: 'Mexerica/loja' }],
    ['look', { projectId: id, folder: 'Mexerica/loja', repos: ['acme/site'] }],
  ])
})

test('returns the unpublished local folder list and a moved folder refusal', async (t) => {
  const { root } = await workspace(t)

  await mkdir(path.join(root, 'local'), { recursive: true })
  git(path.join(root, 'local'), 'init', '-b', 'main')
  const listed = await runLocalStart('team', { kind: 'localRepos', projectId: id }, deps(root))

  assert.deepEqual(listed, { ok: true, value: [{ name: 'local', branch: 'main' }] })
  assert.deepEqual(await runLocalStart('team', { kind: 'localRepos', projectId: id }, deps(null)), {
    ok: false,
    status: FOLDER_MOVED,
    message: 'The project folder moved on this computer',
  })
})

test('hides internal errors and keeps secret-files details generic', async (t) => {
  const { root } = await workspace(t)
  const dest = path.join(root, 'localapp')

  await mkdir(dest, { recursive: true })
  git(dest, 'init', '-b', 'main')
  git(dest, 'config', 'user.name', 'Ops Test')
  git(dest, 'config', 'user.email', 'ops-test@example.invalid')
  await writeFile(path.join(dest, '.env'), 'SECRET=1\n')
  git(dest, 'add', '.env')
  git(dest, 'commit', '-m', 'Add env')

  const failed = await runLocalStart(
    'team',
    { kind: 'publishLocal', projectId: id, name: 'localapp', owner: 'acme', isPublic: false },
    deps(root),
  )

  assert.deepEqual(failed, {
    ok: false,
    status: 400,
    message: LOCAL_GENERIC_ERROR,
    code: 'secret-files',
    files: ['.env'],
  })

  const missing = await runLocalStart(
    'team',
    { kind: 'localRepos', projectId: '00000000-0000-4000-8000-000000000099' },
    deps(root),
  )

  assert.deepEqual(missing, { ok: false, status: 400, message: LOCAL_GENERIC_ERROR })
})
