/* eslint-disable sonarjs/no-os-command-from-path */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

import { GithubGitError, networkGit } from '../github-git/network.ts'

import { cancelClone, cloneStates, startClone, waitForClones } from './clone.ts'

import type { SignedIn } from '../../account-request.ts'
import type { CloneContext } from './clone.ts'
import type { TestContext } from 'node:test'

const TOKEN = 'ghs_secret_token_1383'
const account = {
  epoch: 0,
  api: 'https://example.invalid',
  userId: 'user',
  token: 'session-token',
  signal: new AbortController().signal,
} satisfies SignedIn
const otherAccount = { ...account, userId: 'other' }

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()

async function workspace(t: TestContext) {
  const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-clone-')))
  const root = path.join(temp, 'projects', 'loja')

  t.after(() => rm(temp, { recursive: true, force: true }))

  return { temp, root }
}

async function bareRepo(temp: string) {
  const source = path.join(temp, 'source')
  const bare = path.join(temp, 'acme', 'app.git')

  await mkdir(source)
  git(source, 'init', '-b', 'main')
  git(source, 'config', 'user.name', 'Clone Test')
  git(source, 'config', 'user.email', 'clone-test@example.invalid')
  await writeFile(path.join(source, 'readme.txt'), 'base\n')
  git(source, 'add', '.')
  git(source, 'commit', '-m', 'base')
  await mkdir(path.dirname(bare), { recursive: true })
  git(temp, 'clone', '--bare', source, bare)

  return { bare, url: pathToFileURL(bare).href }
}

type Git = NonNullable<CloneContext['git']>

function context(root: string, options: Partial<CloneContext> = {}): CloneContext {
  return {
    account,
    root,
    allowProtocol: 'file',
    timeoutMs: 10_000,
    github: {
      installation: async (_account, _team, owner) =>
        owner === 'acme' ? { installationId: 42, accountLogin: 'acme' } : null,
      token: async () => ({ token: TOKEN, expiresAt: null, commitCoAuthor: null }),
    },
    ...options,
  }
}

const input = (projectId: string, fullName = 'acme/app') => ({
  projectId,
  repos: ['acme/app'],
  fullName,
})

const exists = (target: string) =>
  stat(target).then(
    () => true,
    () => false,
  )

const aborting = async (
  cwd: string,
  dest: string,
  options: Parameters<Git>[2],
  onCreated?: () => void,
) => {
  await mkdir(path.join(cwd, dest), { recursive: true })
  await writeFile(path.join(cwd, dest, 'partial.txt'), 'x')
  onCreated?.()

  return await new Promise<string>((_resolve, reject) => {
    const fail = () => reject(new GithubGitError('cancelled', 'Cancelled'))

    if (options.signal?.aborted) fail()
    else options.signal?.addEventListener('abort', fail, { once: true })
  })
}

test('clones in the background, reports ready and never puts the token in argv', async (t) => {
  const { temp, root } = await workspace(t)
  const { url } = await bareRepo(temp)
  const projectId = randomUUID()
  const seen: string[][] = []
  let reported = 0
  const ctx = context(root, {
    remoteUrl: () => url,
    report: async () => {
      reported += 1
    },
    git: async (cwd, args, options) => {
      seen.push(args)

      return await networkGit(cwd, args, options)
    },
  })

  assert.equal((await startClone('team', input(projectId), ctx)).state, 'cloning')
  await waitForClones(root, { capMs: 10_000 })
  assert.deepEqual(cloneStates(account, 'team', projectId), [
    { fullName: 'acme/app', state: 'ready' },
  ])
  assert.equal(reported, 1)
  assert.equal(await exists(path.join(root, 'app', '.git')), true)
  assert.equal(seen.length, 1)
  assert.ok(!seen[0]?.some((arg) => arg.includes(TOKEN)))
  assert.deepEqual(await readFile(path.join(root, 'app', 'readme.txt'), 'utf8'), 'base\n')
  assert.deepEqual(cloneStates(otherAccount, 'team', projectId), [])
  assert.deepEqual(cloneStates(account, 'other-team', projectId), [])
})

test('refuses bad full names, path traversal, a broad folder and a non-empty destination', async (t) => {
  const { temp, root } = await workspace(t)
  const { url } = await bareRepo(temp)
  const projectId = randomUUID()
  const ctx = context(root, { remoteUrl: () => url })

  for (const bad of [
    '../evil/repo',
    'acme/../app',
    'acme/app.git',
    'acme/other',
    '--upload-pack=acme/app',
    'file://acme/app',
    'ext::acme/app',
    'acme',
    '',
  ])
    await assert.rejects(
      () => startClone('team', input(projectId, bad), ctx),
      /Invalid repository|not part/,
    )

  await assert.rejects(
    () => startClone('team', input(projectId), context(os.homedir(), { remoteUrl: () => url })),
    /Choose a folder/,
  )
  await assert.rejects(
    () => startClone('team', input(projectId), context('', { remoteUrl: () => url })),
    /Invalid project directory/,
  )
  assert.equal(await exists(path.join(root, '..', 'app')), false)
  await mkdir(path.join(root, 'app'), { recursive: true })
  await writeFile(path.join(root, 'app', 'keep.txt'), 'mine\n')
  await assert.rejects(() => startClone('team', input(projectId), ctx), /not empty/)
  assert.equal(await readFile(path.join(root, 'app', 'keep.txt'), 'utf8'), 'mine\n')
})

test('a missing GitHub connection fails with auth without touching anything', async (t) => {
  const { temp, root } = await workspace(t)
  const { url } = await bareRepo(temp)
  const projectId = randomUUID()
  const ctx = context(root, {
    remoteUrl: () => url,
    github: {
      installation: async () => null,
      token: async () => ({ token: TOKEN, expiresAt: null, commitCoAuthor: null }),
    },
  })

  await startClone('team', input(projectId), ctx)
  await waitForClones(root, { capMs: 5000 })
  assert.deepEqual(cloneStates(account, 'team', projectId), [
    { fullName: 'acme/app', state: 'failed', kind: 'auth' },
  ])
  assert.equal(await exists(path.join(root, 'app')), false)
})

test('a failure keeps an empty folder that already existed and removes the one it created', async (t) => {
  const { root } = await workspace(t)
  const projectId = randomUUID()
  const preexisting = path.join(root, 'app')

  await mkdir(preexisting, { recursive: true })
  const failing = async (cwd: string) => {
    await writeFile(path.join(cwd, 'app', 'partial.txt'), 'x')

    throw new GithubGitError('network', 'GitHub is unreachable')
  }

  await startClone('team', input(projectId), context(root, { git: failing }))
  await waitForClones(root, { capMs: 5000 })
  assert.deepEqual(cloneStates(account, 'team', projectId), [
    { fullName: 'acme/app', state: 'failed', kind: 'network' },
  ])
  assert.equal(await readFile(path.join(preexisting, 'partial.txt'), 'utf8'), 'x')

  const freshRoot = path.join(path.dirname(root), 'fresh')
  const failingFresh = async (cwd: string) => {
    await mkdir(path.join(cwd, 'app'), { recursive: true })
    await writeFile(path.join(cwd, 'app', 'partial.txt'), 'x')

    throw new GithubGitError('network', 'GitHub is unreachable')
  }

  await startClone('team', input(projectId), context(freshRoot, { git: failingFresh }))
  await waitForClones(freshRoot, { capMs: 5000 })
  assert.deepEqual(cloneStates(account, 'team', projectId), [
    { fullName: 'acme/app', state: 'failed', kind: 'network' },
  ])
  assert.equal(await exists(path.join(freshRoot, 'app')), false)
})

test('cancelling removes only a destination created by this clone', async (t) => {
  const { root } = await workspace(t)
  const projectId = randomUUID()
  let started: () => void = () => {}
  const began = new Promise<void>((resolve) => {
    started = resolve
  })
  const slow: Git = (cwd, _args, options) => aborting(cwd, 'app', options, started)

  await startClone('team', input(projectId), context(root, { git: slow }))
  await began
  assert.equal(cancelClone(account, 'team', projectId, 'acme/app'), true)
  await waitForClones(root, { capMs: 5000 })
  assert.deepEqual(cloneStates(account, 'team', projectId), [
    { fullName: 'acme/app', state: 'failed', kind: 'cancelled' },
  ])
  assert.equal(await exists(path.join(root, 'app')), false)
  assert.equal(cancelClone(account, 'team', projectId, 'acme/app'), false)

  const preexisting = path.join(path.dirname(root), 'kept')
  const projectId2 = randomUUID()
  let keptBegun: () => void = () => {}
  const keptStarted = new Promise<void>((resolve) => {
    keptBegun = resolve
  })
  const keptSlow: Git = (cwd, _args, options) => aborting(cwd, 'app', options, keptBegun)

  await mkdir(path.join(preexisting, 'app'), { recursive: true })
  await startClone('team', input(projectId2), context(preexisting, { git: keptSlow }))
  await keptStarted
  assert.equal(cancelClone(account, 'team', projectId2, 'acme/app'), true)
  await waitForClones(preexisting, { capMs: 5000 })
  assert.equal(await exists(path.join(preexisting, 'app', 'partial.txt')), true)
})

test('waitForClones waits for a clone in that folder and lets go at the cap', async (t) => {
  const { root } = await workspace(t)
  const projectId = randomUUID()
  let finish: () => void = () => {}
  const done = new Promise<void>((resolve) => {
    finish = resolve
  })
  const slow: Git = async () => {
    await done

    return ''
  }

  await startClone('team', input(projectId), context(root, { git: slow }))
  const waiting = waitForClones(path.join(root, 'app'), { capMs: 5000 })
  let released = false

  void waiting.then(() => {
    released = true
  })
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(released, false)
  finish()
  await waiting
  assert.equal(released, true)

  const never: Git = (_cwd, _args, options) =>
    new Promise<string>((_resolve, reject) => {
      const fail = () => reject(new GithubGitError('cancelled', 'Cancelled'))

      if (options.signal?.aborted) fail()
      else options.signal?.addEventListener('abort', fail, { once: true })
    })

  await startClone('team', input(projectId, 'acme/app'), context(root, { git: never }))
  // The ready entry is replaced by a new cloning one under the same project.
  const startedAt = Date.now()

  await waitForClones(root, { capMs: 40 })
  assert.ok(Date.now() - startedAt >= 30)
  const outsideAt = Date.now()

  await waitForClones(path.join(path.dirname(root), 'elsewhere'), { capMs: 5000 })
  assert.ok(Date.now() - outsideAt < 1000)
  cancelClone(account, 'team', projectId, 'acme/app')
  await waitForClones(root, { capMs: 5000 })
})

test('starting the same clone twice shares the running one', async (t) => {
  const { root } = await workspace(t)
  const projectId = randomUUID()
  let finishes = 0
  const slow: Git = async () => {
    finishes += 1
    await new Promise((resolve) => setTimeout(resolve, 30))

    return ''
  }

  await startClone('team', input(projectId), context(root, { git: slow }))
  assert.equal(
    (await startClone('team', input(projectId), context(root, { git: slow }))).state,
    'cloning',
  )
  await waitForClones(root, { capMs: 5000 })
  assert.equal(finishes, 1)
  assert.deepEqual(cloneStates(account, 'team', projectId), [
    { fullName: 'acme/app', state: 'ready' },
  ])
})
