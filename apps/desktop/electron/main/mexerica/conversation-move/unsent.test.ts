import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { moveFolderReply } from './folder.ts'
import { unsentChangesReply, unsentInAgentReply } from './unsent.ts'

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    // Real Git from the developer's PATH, with fixed arguments on a temporary folder.
    // eslint-disable-next-line sonarjs/no-os-command-from-path
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-C', cwd, ...args],
    { stdio: 'pipe' },
  )

function commit(repo: string, name: string) {
  writeFileSync(path.join(repo, name), name)
  git(repo, 'add', name)
  git(repo, 'commit', '--no-gpg-sign', '-m', name)
}

/** A repository in `parent` with one commit, sent to its remote. */
function sentRepository(parent: string, name: string) {
  const remote = path.join(parent, `${name}.git`)
  const repo = path.join(parent, name)

  mkdirSync(remote)
  git(remote, 'init', '--bare')
  mkdirSync(repo)
  git(repo, 'init')
  git(repo, 'remote', 'add', 'origin', remote)
  commit(repo, 'first.txt')
  git(repo, 'push', 'origin', 'HEAD')

  return repo
}

async function inTemp(body: (dir: string) => Promise<void>) {
  const dir = mkdtempSync(path.join(tmpdir(), 'unsent-'))

  try {
    await body(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const unsent = async (folder: string) => JSON.parse(await unsentChangesReply(folder)) as unknown
const counts = (files: number, commits: number, noRemote = false) => ({
  unsent: { files, commits, noRemote },
})

test('a repository with everything sent has nothing to leave behind', () =>
  inTemp(async (dir) => {
    assert.deepEqual(await unsent(sentRepository(dir, 'app')), counts(0, 0))
  }))

test('counts changed, staged and untracked files once each, and commits not sent', () =>
  inTemp(async (dir) => {
    const repo = sentRepository(dir, 'app')

    commit(repo, 'second.txt')
    writeFileSync(path.join(repo, 'first.txt'), 'staged')
    git(repo, 'add', 'first.txt')
    writeFileSync(path.join(repo, 'first.txt'), 'and changed again')
    writeFileSync(path.join(repo, 'second.txt'), 'changed')
    writeFileSync(path.join(repo, 'new.txt'), 'untracked')

    assert.deepEqual(await unsent(repo), counts(3, 1))
  }))

test('says when there is no remote, or no Git at all', () =>
  inTemp(async (dir) => {
    const repo = path.join(dir, 'local')

    mkdirSync(repo)
    assert.deepEqual(await unsent(repo), counts(0, 0, true))
    git(repo, 'init')
    assert.deepEqual(await unsent(repo), counts(0, 0, true))
    commit(repo, 'only.txt')
    assert.deepEqual(await unsent(repo), counts(0, 1, true))
  }))

test('a folder outside Git adds up the repositories directly inside it', () =>
  inTemp(async (dir) => {
    const folder = path.join(dir, 'work')

    mkdirSync(folder)
    const one = sentRepository(folder, 'one')
    const two = sentRepository(folder, 'two')

    // The bare remotes hold no `.git`, so they are not counted as repositories.
    commit(one, 'more.txt')
    writeFileSync(path.join(two, 'new.txt'), 'x')

    assert.deepEqual(await unsent(folder), counts(1, 1))
  }))

test('more repositories than it counts is no answer, never a partial one', () =>
  inTemp(async (dir) => {
    for (let index = 0; index <= 20; index++) {
      const repo = path.join(dir, `repo-${String(index)}`)

      mkdirSync(repo)
      git(repo, 'init')
    }

    assert.deepEqual(await unsent(dir), { error: 'unsent_failed' })
  }))

test('refuses a bad path and reports a folder it cannot read', async () => {
  for (const bad of ['relative/dir', 42, '/a\0b'])
    assert.deepEqual(JSON.parse(await unsentChangesReply(bad)), { error: 'invalid_path' })
  await inTemp(async (dir) => {
    assert.deepEqual(await unsent(path.join(dir, 'gone')), { error: 'unsent_failed' })
  })
})

test('a move asks for it through the folder questions', () =>
  inTemp(async (dir) => {
    assert.deepEqual(
      JSON.parse((await moveFolderReply({ action: 'unsentChanges', path: dir })) ?? ''),
      counts(0, 0, true),
    )
  }))

const inAgent = async (folder: string) => JSON.parse(await unsentInAgentReply(folder)) as unknown

test('adds up every repository an agent has, however its conversations nest them', () =>
  inTemp(async (dir) => {
    const first = path.join(dir, 'agent', 'one')
    const second = path.join(dir, 'agent', 'two', 'work')

    mkdirSync(first, { recursive: true })
    mkdirSync(second, { recursive: true })
    writeFileSync(path.join(sentRepository(first, 'app'), 'new.txt'), 'new')
    commit(sentRepository(second, 'site'), 'second.txt')
    rmSync(path.join(first, 'app.git'), { recursive: true })
    rmSync(path.join(second, 'site.git'), { recursive: true })

    assert.deepEqual(await inAgent(path.join(dir, 'agent')), counts(1, 1))
  }))

test('an agent with no repository has nothing unsent', () =>
  inTemp(async (dir) => {
    writeFileSync(path.join(dir, 'notes.txt'), 'notes')
    assert.deepEqual(await inAgent(dir), counts(0, 0))
  }))

test('a folder deeper than it looks is unknown, never nothing', () =>
  inTemp(async (dir) => {
    mkdirSync(path.join(dir, 'a/b/c/d/e/f/g'), { recursive: true })
    assert.deepEqual(await inAgent(dir), { error: 'unsent_failed' })
  }))
