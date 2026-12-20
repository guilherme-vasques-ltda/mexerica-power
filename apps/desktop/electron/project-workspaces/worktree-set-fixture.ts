// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { Worktrees } from './worktrees.ts'

import type { TestContext } from 'node:test'

export const guard = () => {}
export const git = (cwd: string, ...args: string[]) =>
  // Use the fixture machine's Git, as the Desktop does. All inputs are test-owned.
  // eslint-disable-next-line sonarjs/no-os-command-from-path
  execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()

export async function makeRepo(temp: string, name: string) {
  const root = path.join(temp, name)

  await mkdir(root, { recursive: true })
  git(root, 'init', '-b', 'main')
  git(root, 'config', 'user.name', 'Workspace Set Test')
  git(root, 'config', 'user.email', 'workspace-set-test@example.invalid')
  await writeFile(path.join(root, 'readme.txt'), `${name}\n`)
  git(root, 'add', '.')
  git(root, 'commit', '-m', 'base')

  return root
}

export async function fixture(t: TestContext) {
  const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-worktree-sets-')))
  const directory = path.join(temp, 'app-data', 'scope')

  t.after(() => rm(temp, { recursive: true, force: true }))
  const store = new Worktrees(directory)
  const roots = await Promise.all(['one', 'two', 'three'].map((name) => makeRepo(temp, name)))
  const projects = await Promise.all(roots.map((root) => store.authorize(root, guard)))
  const createSet = (
    projectIds: string[],
    sessionId = randomUUID(),
    branchSlug = 'task',
    runGuard = guard,
  ) => store.createSet({ projectIds, sessionId, runtimeId: 'local-runtime', branchSlug }, runGuard)

  return { temp, directory, store, roots, projects, createSet }
}
