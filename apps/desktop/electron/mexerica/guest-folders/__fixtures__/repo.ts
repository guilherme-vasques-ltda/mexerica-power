import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import type { TestContext } from 'node:test'

export const git = (cwd: string, ...args: string[]) =>
  // Use the fixture machine's Git, as the Desktop does. All inputs are test-owned.
  // eslint-disable-next-line sonarjs/no-os-command-from-path
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()

export async function write(root: string, files: Record<string, string>) {
  for (const [name, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true })
    await writeFile(path.join(root, name), content)
  }
}

export const lines = (word: string) =>
  Array.from({ length: 12 }, (_, i) => `${word} line number ${i}\n`).join('')

/** A copy of a repository whose project lives in apps/site, with a personal Git ignore file. */
export async function fixture(t: TestContext, extra: Record<string, string> = {}) {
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
    'apps/site/tracked.log': lines('tracked but ignored'),
    'apps/site/gone.log': 'deleted and ignored\n',
    'apps/site/build/old.txt': lines('moved'),
    'apps/site/.env': `TOKEN=ENV-SECRET-MARK\n${lines('SECRET-MARK env')}`,
    'apps/site/nested/.gitignore': 'private.txt\n',
    'apps/site/nested/private.txt': 'nested\n',
    'apps/site/notes.mine': 'personal\n',
    'apps/site/plain.txt': lines('plain'),
    'apps/other/outside.txt': 'outside\n',
    'apps/other/incoming.txt': lines('SECRET-MARK incoming'),
    ...extra,
  })
  git(root, 'add', '-f', '.')
  git(root, 'commit', '-m', 'base')
  const baseCommit = git(root, 'rev-parse', 'HEAD')

  git(root, 'worktree', 'add', '-b', 'mep/task', worktreeRoot, 'main')
  const record = {
    id: randomUUID(),
    state: 'ready',
    worktreeRoot,
    sourceRoot: path.join(root, 'apps/site'),
    relativeProjectPath: 'apps/site',
    baseBranch: 'main',
    baseCommit,
  }

  return { record, root, worktreeRoot, home, site: path.join(worktreeRoot, 'apps/site') }
}
