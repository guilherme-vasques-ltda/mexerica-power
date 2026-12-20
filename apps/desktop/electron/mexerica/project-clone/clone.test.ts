/* eslint-disable sonarjs/no-os-command-from-path */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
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
const team = 'team'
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
      installation: async (_account, _teamId, owner) =>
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

const wait = (root: string, options: { capMs?: number } = {}) =>
  waitForClones({ account, teamId: team, path: root }, options)

const exists = (target: string) =>
  stat(target).then(
    () => true,
    () => false,
  )

const aborting = async (
  _cwd: string,
  args: string[],
  options: Parameters<Git>[2],
  onCreated?: () => void,
): Promise<string> => {
  const target = args.at(-1) ?? ''

  await mkdir(target, { recursive: true })
  await writeFile(path.join(target, 'partial.txt'), 'x')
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

  assert.equal((await startClone(team, input(projectId), ctx)).state, 'cloning')
  await wait(root, { capMs: 10_000 })
  assert.deepEqual(cloneStates(account, team, projectId), [
    { fullName: 'acme/app', state: 'ready' },
  ])
  assert.equal(reported, 1)
  assert.equal(await exists(path.join(root, 'app', '.git')), true)
  assert.equal(seen.length, 1)
  assert.ok(!seen[0]?.some((arg) => arg.includes(TOKEN)))
  assert.deepEqual(await readFile(path.join(root, 'app', 'readme.txt'), 'utf8'), 'base\n')
  assert.deepEqual(await readdir(root), ['app'])
  assert.deepEqual(cloneStates(otherAccount, team, projectId), [])
  assert.deepEqual(cloneStates(account, 'other-team', projectId), [])
})

test('two concurrent starts share one clone and leave the good clone untouched', async (t) => {
  const { temp, root } = await workspace(t)
  const { url } = await bareRepo(temp)
  const projectId = randomUUID()
  let gitCalls = 0
  const shared = context(root, {
    remoteUrl: () => url,
    github: {
      installation: async () => ({ installationId: 42, accountLogin: 'acme' }),
      token: async () => {
        await new Promise((resolve) => setTimeout(resolve, 40))

        return { token: TOKEN, expiresAt: null, commitCoAuthor: null }
      },
    },
    git: async (cwd, args, options) => {
      gitCalls += 1

      return await networkGit(cwd, args, options)
    },
  })
  const losing = context(root, {
    remoteUrl: () => url,
    github: {
      installation: async () => null,
      token: async () => ({ token: TOKEN, expiresAt: null, commitCoAuthor: null }),
    },
    git: async () => {
      throw new GithubGitError('network', 'Should not run')
    },
  })

  const [first, second] = await Promise.all([
    startClone(team, input(projectId), shared),
    startClone(team, input(projectId), losing),
  ])

  assert.equal(first.state, 'cloning')
  assert.equal(second.state, 'cloning')
  await wait(root, { capMs: 10_000 })
  assert.equal(gitCalls, 1)
  assert.deepEqual(cloneStates(account, team, projectId), [
    { fullName: 'acme/app', state: 'ready' },
  ])
  assert.deepEqual(await readFile(path.join(root, 'app', 'readme.txt'), 'utf8'), 'base\n')
  assert.deepEqual(await readdir(root), ['app'])
})

test('refuses bad full names, path traversal, a broad folder and a symlinked root', async (t) => {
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
      () => startClone(team, input(projectId, bad), ctx),
      /Invalid repository|not part/,
    )

  await assert.rejects(
    () => startClone(team, input(projectId), context(os.homedir(), { remoteUrl: () => url })),
    /Choose a folder/,
  )
  await assert.rejects(
    () => startClone(team, input(projectId), context('', { remoteUrl: () => url })),
    /Invalid project directory/,
  )
  assert.equal(await exists(path.join(root, '..', 'app')), false)

  const linkedRoot = path.join(temp, 'projects', 'linked')
  const outside = path.join(temp, 'outside')

  await mkdir(outside, { recursive: true })
  await mkdir(path.dirname(linkedRoot), { recursive: true })
  await symlink(outside, linkedRoot)
  await startClone(team, input(projectId), context(linkedRoot, { remoteUrl: () => url }))
  await wait(linkedRoot, { capMs: 5000 })
  assert.deepEqual(cloneStates(account, team, projectId), [
    { fullName: 'acme/app', state: 'failed', kind: 'unknown' },
  ])
  assert.equal(await exists(path.join(outside, 'app')), false)
})

test('a non-empty destination fails in the background without touching its files', async (t) => {
  const { temp, root } = await workspace(t)
  const { url } = await bareRepo(temp)
  const projectId = randomUUID()
  const ctx = context(root, { remoteUrl: () => url })

  await mkdir(path.join(root, 'app'), { recursive: true })
  await writeFile(path.join(root, 'app', 'keep.txt'), 'mine\n')
  assert.equal((await startClone(team, input(projectId), ctx)).state, 'cloning')
  await wait(root, { capMs: 5000 })
  assert.deepEqual(cloneStates(account, team, projectId), [
    { fullName: 'acme/app', state: 'failed', kind: 'unknown' },
  ])
  assert.equal(await readFile(path.join(root, 'app', 'keep.txt'), 'utf8'), 'mine\n')
  assert.deepEqual(await readdir(root), ['app'])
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

  await startClone(team, input(projectId), ctx)
  await wait(root, { capMs: 5000 })
  assert.deepEqual(cloneStates(account, team, projectId), [
    { fullName: 'acme/app', state: 'failed', kind: 'auth' },
  ])
  assert.equal(await exists(path.join(root, 'app')), false)
})

test('a failure keeps a preexisting destination and cleans only its temporary folder', async (t) => {
  const { root } = await workspace(t)
  const projectId = randomUUID()
  const preexisting = path.join(root, 'app')

  await mkdir(preexisting, { recursive: true })
  const failing: Git = async (_cwd, args) => {
    const target = args.at(-1) ?? ''

    await writeFile(path.join(target, 'partial.txt'), 'x')

    throw new GithubGitError('network', 'GitHub is unreachable')
  }

  await startClone(team, input(projectId), context(root, { git: failing }))
  await wait(root, { capMs: 5000 })
  assert.deepEqual(cloneStates(account, team, projectId), [
    { fullName: 'acme/app', state: 'failed', kind: 'network' },
  ])
  assert.deepEqual(await readdir(preexisting), [])
  assert.deepEqual(await readdir(root), ['app'])

  const freshRoot = path.join(path.dirname(root), 'fresh')

  await startClone(team, input(projectId), context(freshRoot, { git: failing }))
  await wait(freshRoot, { capMs: 5000 })
  assert.deepEqual(cloneStates(account, team, projectId), [
    { fullName: 'acme/app', state: 'failed', kind: 'network' },
  ])
  assert.equal(await exists(path.join(freshRoot, 'app')), false)
  assert.deepEqual(await readdir(freshRoot), [])
})

test('cancelling cleans only its temporary folder and leaves a preexisting destination', async (t) => {
  const { root } = await workspace(t)
  const projectId = randomUUID()
  let started: () => void = () => {}
  const began = new Promise<void>((resolve) => {
    started = resolve
  })
  const slow: Git = (cwd, args, options) => aborting(cwd, args, options, started)

  await startClone(team, input(projectId), context(root, { git: slow }))
  await began
  assert.equal(cancelClone(account, team, projectId, 'acme/app'), true)
  await wait(root, { capMs: 5000 })
  assert.deepEqual(cloneStates(account, team, projectId), [
    { fullName: 'acme/app', state: 'failed', kind: 'cancelled' },
  ])
  assert.deepEqual(await readdir(root), [])
  assert.equal(cancelClone(account, team, projectId, 'acme/app'), false)

  const preexisting = path.join(path.dirname(root), 'kept')
  const projectId2 = randomUUID()
  let keptBegun: () => void = () => {}
  const keptStarted = new Promise<void>((resolve) => {
    keptBegun = resolve
  })
  const keptSlow: Git = (cwd, args, options) => aborting(cwd, args, options, keptBegun)

  await mkdir(path.join(preexisting, 'app'), { recursive: true })
  await startClone(team, input(projectId2), context(preexisting, { git: keptSlow }))
  await keptStarted
  assert.equal(cancelClone(account, team, projectId2, 'acme/app'), true)
  await wait(preexisting, { capMs: 5000 })
  assert.deepEqual(await readdir(preexisting), ['app'])
  assert.deepEqual(await readdir(path.join(preexisting, 'app')), [])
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

  await startClone(team, input(projectId), context(root, { git: slow }))
  const waiting = wait(path.join(root, 'app'), { capMs: 5000 })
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

  await startClone(team, input(projectId, 'acme/app'), context(root, { git: never }))
  const startedAt = Date.now()

  await wait(root, { capMs: 40 })
  assert.ok(Date.now() - startedAt >= 30)
  const outsideAt = Date.now()

  await wait(path.join(path.dirname(root), 'elsewhere'), { capMs: 5000 })
  assert.ok(Date.now() - outsideAt < 1000)
  cancelClone(account, team, projectId, 'acme/app')
  await wait(root, { capMs: 5000 })
})

test('waitForClones ignores clones of another account or team', async (t) => {
  const { root } = await workspace(t)
  const projectId = randomUUID()
  const never: Git = (_cwd, _args, options) =>
    new Promise<string>((_resolve, reject) => {
      const fail = () => reject(new GithubGitError('cancelled', 'Cancelled'))

      if (options.signal?.aborted) fail()
      else options.signal?.addEventListener('abort', fail, { once: true })
    })

  const otherTeamProject = randomUUID()

  await startClone(team, input(projectId), context(root, { account: otherAccount, git: never }))
  await startClone('other-team', input(otherTeamProject), context(root, { git: never }))
  const started = Date.now()

  await waitForClones({ account, teamId: team, path: root }, { capMs: 5000 })
  assert.ok(Date.now() - started < 200)
  cancelClone(otherAccount, team, projectId, 'acme/app')
  cancelClone(account, 'other-team', otherTeamProject, 'acme/app')
  await waitForClones({ account: otherAccount, teamId: team, path: root }, { capMs: 5000 })
  await waitForClones({ account, teamId: 'other-team', path: root }, { capMs: 5000 })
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

  await startClone(team, input(projectId), context(root, { git: slow }))
  assert.equal(
    (await startClone(team, input(projectId), context(root, { git: slow }))).state,
    'cloning',
  )
  await wait(root, { capMs: 5000 })
  assert.equal(finishes, 1)
  assert.deepEqual(cloneStates(account, team, projectId), [
    { fullName: 'acme/app', state: 'ready' },
  ])
})
