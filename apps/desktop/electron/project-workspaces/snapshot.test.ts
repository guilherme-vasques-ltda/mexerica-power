import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { releaseConversation } from './registry.ts'
import { Worktrees } from './worktrees.ts'

const git = (cwd: string, ...args: string[]) =>
  // eslint-disable-next-line sonarjs/no-os-command-from-path
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()

test('the copy for a plan has what the person has not committed, and leaves their project alone', async (t) => {
  const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-snapshot-')))

  t.after(() => rm(temp, { recursive: true, force: true }))
  const root = path.join(temp, 'loja')

  await mkdir(root)
  git(root, 'init', '-b', 'main')
  git(root, 'config', 'user.name', 'Test')
  git(root, 'config', 'user.email', 'test@example.invalid')
  await writeFile(path.join(root, 'changed.txt'), 'old\n')
  await writeFile(path.join(root, 'removed.txt'), 'x\n')
  await writeFile(path.join(root, '.gitignore'), 'secret.txt\n')
  git(root, 'add', '.')
  git(root, 'commit', '-m', 'base')
  await writeFile(path.join(root, 'changed.txt'), 'new\n')
  await writeFile(path.join(root, 'staged.txt'), 'staged\n')
  git(root, 'add', 'staged.txt')
  await writeFile(path.join(root, 'untracked.txt'), 'untracked\n')
  await writeFile(path.join(root, 'secret.txt'), 'secret\n')
  await rm(path.join(root, 'removed.txt'))
  const before = [git(root, 'status', '--porcelain'), git(root, 'rev-parse', 'HEAD')]
  const store = new Worktrees(path.join(temp, 'app', 'scope'))
  const project = await store.authorize(root, () => {})
  const copy = await store.create(
    {
      projectId: project.id,
      sessionId: randomUUID(),
      runtimeId: 'r',
      branchSlug: 'plan',
      snapshot: true,
    },
    () => {},
  )

  assert.equal(copy.forPlan, true)
  const read = (name: string) => readFile(path.join(copy.workspacePath, name), 'utf8')

  assert.equal(await read('changed.txt'), 'new\n')
  assert.equal(await read('staged.txt'), 'staged\n')
  assert.equal(await read('untracked.txt'), 'untracked\n')
  assert.equal(existsSync(path.join(copy.workspacePath, 'removed.txt')), false)
  assert.equal(existsSync(path.join(copy.workspacePath, 'secret.txt')), false)
  assert.deepEqual([git(root, 'status', '--porcelain'), git(root, 'rev-parse', 'HEAD')], before)
  await writeFile(path.join(copy.workspacePath, 'changed.txt'), 'by the Agent\n')
  assert.equal(await readFile(path.join(root, 'changed.txt'), 'utf8'), 'new\n')
  // Approved, the conversation works in the project: nothing may tie it to the copy any more.
  assert.equal(store.binding(copy.sessionId!)?.id, copy.id)
  store.registry.update((data) => {
    releaseConversation(data, copy.sessionId!)
  })
  assert.equal(store.binding(copy.sessionId!), undefined)
})
