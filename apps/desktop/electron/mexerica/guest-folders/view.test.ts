import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFile, mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { MAX_BODY_BYTES, guestView } from './view.ts'

import type { TestContext } from 'node:test'

const git = (cwd: string, ...args: string[]) =>
  // Use the fixture machine's Git, as the Desktop does. All inputs are test-owned.
  // eslint-disable-next-line sonarjs/no-os-command-from-path
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()

async function write(root: string, files: Record<string, string>) {
  for (const [name, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true })
    await writeFile(path.join(root, name), content)
  }
}

const lines = (word: string) => Array.from({ length: 12 }, (_, i) => `${word} ${i}\n`).join('')

/** A copy of a repository whose project lives in apps/site, with a personal Git ignore file. */
async function fixture(t: TestContext) {
  const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-guest-view-')))
  const home = path.join(temp, 'home')
  const before = { HOME: process.env.HOME, XDG: process.env.XDG_CONFIG_HOME }

  t.after(async () => {
    process.env.HOME = before.HOME
    if (before.XDG) process.env.XDG_CONFIG_HOME = before.XDG
    await rm(temp, { recursive: true, force: true })
  })
  await write(home, {
    '.gitconfig': '[include]\n  path = extra\n',
    extra: '[core]\n  excludesFile = ~/personal-ignore\n',
    'personal-ignore': '*.mine\n',
  })
  process.env.HOME = home
  delete process.env.XDG_CONFIG_HOME
  const root = path.join(temp, 'source')
  const worktreeRoot = path.join(temp, 'worktree')

  await mkdir(root)
  git(root, 'init', '-b', 'main')
  git(root, 'config', 'user.name', 'Guest View Test')
  git(root, 'config', 'user.email', 'guest-view@example.invalid')
  await write(root, {
    '.gitignore': '*.log\nbuild/\n',
    'apps/site/app.txt': 'old\n',
    'apps/site/tracked.log': 'tracked but ignored\n',
    'apps/site/gone.log': 'deleted and ignored\n',
    'apps/site/build/old.txt': lines('moved'),
    'apps/site/.env': 'TOKEN=1\n',
    'apps/site/nested/.gitignore': 'private.txt\n',
    'apps/site/nested/private.txt': 'nested\n',
    'apps/site/notes.mine': 'personal\n',
    'apps/site/plain.txt': lines('plain'),
    'apps/other/outside.txt': 'outside\n',
    'apps/other/incoming.txt': lines('incoming'),
  })
  git(root, 'add', '-f', '.')
  git(root, 'commit', '-m', 'base')
  const baseCommit = git(root, 'rev-parse', 'HEAD')

  git(root, 'worktree', 'add', '-b', 'mep/task', worktreeRoot, 'main')
  const record = {
    id: randomUUID(),
    state: 'ready',
    worktreeRoot,
    relativeProjectPath: 'apps/site',
    baseBranch: 'main',
    baseCommit,
  }

  return { record, worktreeRoot, home }
}

test('ignored files never leave the computer', async (t) => {
  const { record, worktreeRoot, home } = await fixture(t)
  const site = path.join(worktreeRoot, 'apps/site')

  for (const name of ['app.txt', 'tracked.log', '.env', 'nested/private.txt', 'notes.mine'])
    await appendFile(path.join(site, name), 'changed SECRET-MARK\n')
  await appendFile(path.join(worktreeRoot, 'apps/other/outside.txt'), 'changed SECRET-MARK\n')
  await rm(path.join(site, 'gone.log'))
  // Renamed out of an ignored folder, and renamed in from outside the project.
  await rename(path.join(site, 'build/old.txt'), path.join(site, 'moved.txt'))
  await rename(path.join(worktreeRoot, 'apps/other/incoming.txt'), path.join(site, 'incoming.txt'))
  await write(site, {
    'segredo.log': 'SECRET-MARK\n',
    'new.mine': 'SECRET-MARK\n',
    id_rsa: 'SECRET-MARK\n',
    'new.txt': 'hello\n',
  })
  git(worktreeRoot, 'add', '-A')

  const view = await guestView(record)

  assert.equal(view.state, 'ready')
  assert.ok(view.state === 'ready')
  assert.deepEqual(view.files.map((file) => file.path).sort(), ['app.txt', 'new.txt'])
  assert.doesNotMatch(
    JSON.stringify(view.files.filter((file) => file.path !== 'app.txt')),
    /SECRET-MARK|apps\//,
  )
  // tracked.log, gone.log, the move out of build/, .env, nested, notes.mine, new.mine, id_rsa.
  assert.equal(view.hidden, 8)
  assert.match(view.digest, /^[a-f0-9]{64}$/)

  await writeFile(path.join(site, 'app.txt'), 'another\n')
  const next = await guestView(record)

  assert.ok(next.state === 'ready' && next.digest !== view.digest)

  // A Git failure publishes nothing: no list, not even a shorter one.
  await writeFile(path.join(home, '.gitconfig'), '[broken\n')
  await assert.rejects(guestView(record))
})

test('the published version stays under the server limit', async (t) => {
  const { record, worktreeRoot } = await fixture(t)
  const files = Object.fromEntries(
    Array.from({ length: 8 }, (_, i) => [`big-${i}.txt`, `${'x'.repeat(100)}\n`.repeat(1500)]),
  )

  await write(path.join(worktreeRoot, 'apps/site'), files)
  const view = await guestView(record)

  assert.ok(view.state === 'ready')
  assert.equal(view.files.length, 8)
  assert.ok(Buffer.byteLength(JSON.stringify({ files: view.files })) <= MAX_BODY_BYTES)
  assert.ok(view.files.some((file) => file.omitted === 'tooLarge' && !file.patch))
  assert.ok(view.files.some((file) => file.patch))
})
