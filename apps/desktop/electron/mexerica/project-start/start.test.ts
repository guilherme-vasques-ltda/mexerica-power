/* eslint-disable sonarjs/no-os-command-from-path */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { pathToFileURL } from 'node:url'

import { GithubGitError } from '../github-git/network.ts'

import { listLocalRepos, publishLocal, startFromScratch } from './start.ts'

import type { SignedIn } from '../../account-request.ts'
import type { StartContext } from './start.ts'
import type { TestContext } from 'node:test'

const TOKEN = 'ghs_secret_token_1383'
const account = {
  epoch: 0,
  api: 'https://example.invalid',
  userId: 'user',
  token: 'session-token',
  signal: new AbortController().signal,
} satisfies SignedIn
let home = ''
let originalHome: string | undefined

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()

before(async () => {
  originalHome = process.env.HOME
  home = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-start-home-')))
  await writeFile(
    path.join(home, '.gitconfig'),
    '[user]\n\tname = Start Test\n\temail = start-test@example.invalid\n',
  )
  process.env.HOME = home
})

after(async () => {
  if (originalHome === undefined) delete process.env.HOME
  else process.env.HOME = originalHome
  if (home) await rm(home, { recursive: true, force: true })
})

async function workspace(t: TestContext) {
  const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-start-')))
  const root = path.join(temp, 'projects', 'loja')

  t.after(() => rm(temp, { recursive: true, force: true }))

  return { temp, root }
}

async function bareRepo(temp: string, owner: string, repo: string) {
  const bare = path.join(temp, 'remotes', owner, `${repo}.git`)

  await mkdir(path.dirname(bare), { recursive: true })
  execFileSync('git', ['init', '--bare', '-b', 'main', bare], { stdio: 'ignore' })

  return bare
}

const remoteUrl = (temp: string) => (owner: string, repo: string) =>
  pathToFileURL(path.join(temp, 'remotes', owner, `${repo}.git`)).href

function github(accountType: 'User' | 'Organization' = 'Organization') {
  return {
    installation: async () => ({ installationId: 42, accountLogin: 'acme', accountType }),
    token: async () => ({ token: TOKEN, expiresAt: null, commitCoAuthor: null }),
  }
}

function fakeGithub(status = 201, fullName = 'acme/loja-app') {
  const calls: { url: string; method?: string; body?: unknown; headers?: unknown }[] = []
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input)
    const body = init?.body ? JSON.parse(String(init.body)) : undefined

    calls.push({ url, method: init?.method, body, headers: init?.headers })
    if (status >= 400) return new Response('{"message":"nope"}', { status })

    return new Response(
      JSON.stringify({ full_name: fullName, html_url: `https://github.com/${fullName}` }),
      { status },
    )
  }

  return { calls, fetchImpl }
}

function context(root: string, options: Partial<StartContext> = {}): StartContext {
  return {
    account,
    root,
    allowProtocol: 'file',
    timeoutMs: 10_000,
    github: github(),
    ...options,
  }
}

async function localRepo(root: string, name: string, commit = 'base') {
  const dest = path.join(root, name)

  await mkdir(dest, { recursive: true })
  git(dest, 'init', '-b', 'main')
  git(dest, 'config', 'user.name', 'Local Test')
  git(dest, 'config', 'user.email', 'local-test@example.invalid')
  await writeFile(path.join(dest, 'readme.txt'), `${commit}\n`)
  git(dest, 'add', '.')
  git(dest, 'commit', '-m', 'base')

  return dest
}

/** Adds and removes files whose names alone fill more than a million characters of history. */
async function longHistory(dest: string) {
  const dir = path.join(dest, 'many')

  await mkdir(dir)
  await Promise.all(
    Array.from({ length: 5_000 }, (_, i) =>
      writeFile(path.join(dir, `${i}-${'x'.repeat(200)}`), ''),
    ),
  )
  git(dest, 'add', '.')
  git(dest, 'commit', '-q', '-m', 'Add many')
  git(dest, 'rm', '-r', '-q', 'many')
  git(dest, 'commit', '-q', '-m', 'Remove many')
}

const exists = (target: string) =>
  stat(target).then(
    () => true,
    () => false,
  )

test('starts from scratch and publishes a private repository to an organization by default', async (t) => {
  const { temp, root } = await workspace(t)
  const bare = await bareRepo(temp, 'acme', 'loja-app')
  const { calls, fetchImpl } = fakeGithub(201, 'acme/loja-app')
  const result = await startFromScratch(
    'team',
    { name: 'Loja', repoName: 'loja-app', github: { owner: 'acme', isPublic: false } },
    context(root, {
      remoteUrl: remoteUrl(temp),
      fetch: fetchImpl,
      github: github('Organization'),
    }),
  )

  assert.deepEqual(result, { fullName: 'acme/loja-app', branch: 'main' })
  assert.equal(await readFile(path.join(root, 'loja-app', 'README.md'), 'utf8'), '# Loja\n')
  assert.equal(
    await readFile(path.join(root, 'loja-app', '.gitignore'), 'utf8'),
    '.env\n.env.*\n!.env.example\n',
  )
  assert.equal(git(path.join(root, 'loja-app'), 'log', '-1', '--format=%s'), 'Initial commit')
  assert.equal(calls.length, 1)
  assert.match(calls[0].url, /\/orgs\/acme\/repos$/)
  assert.equal(calls[0].method, 'POST')
  assert.deepEqual(calls[0].body, { name: 'loja-app', private: true, auto_init: false })
  assert.equal((calls[0].headers as Record<string, string>).Authorization, `Bearer ${TOKEN}`)
  assert.equal(
    git(bare, 'rev-parse', 'refs/heads/main'),
    git(path.join(root, 'loja-app'), 'rev-parse', 'HEAD'),
  )
  assert.equal(
    git(path.join(root, 'loja-app'), 'config', '--get', 'remote.origin.url'),
    remoteUrl(temp)('acme', 'loja-app'),
  )
  assert.ok(
    !(await readFile(path.join(root, 'loja-app', '.git', 'config'), 'utf8')).includes(TOKEN),
  )
})

test('uses /user/repos for a personal account and makes it public only when asked', async (t) => {
  const { temp, root } = await workspace(t)

  await bareRepo(temp, 'acme', 'loja-app')
  const { calls, fetchImpl } = fakeGithub(201, 'acme/loja-app')
  const result = await startFromScratch(
    'team',
    { name: 'Loja', repoName: 'loja-app', github: { owner: 'acme', isPublic: true } },
    context(root, { remoteUrl: remoteUrl(temp), fetch: fetchImpl, github: github('User') }),
  )

  assert.equal(result.fullName, 'acme/loja-app')
  assert.match(calls[0].url, /\/user\/repos$/)
  assert.deepEqual(calls[0].body, { name: 'loja-app', private: false, auto_init: false })
})

test('a GitHub failure leaves the local folder ready and offers no origin', async (t) => {
  const { temp, root } = await workspace(t)
  const denied = fakeGithub(403)

  const auth = await startFromScratch(
    'team',
    { name: 'Loja', repoName: 'loja-app', github: { owner: 'acme', isPublic: false } },
    context(root, { remoteUrl: remoteUrl(temp), fetch: denied.fetchImpl }),
  )

  assert.deepEqual(auth, { fullName: null, branch: 'main', error: { kind: 'auth' } })
  const dest = path.join(root, 'loja-app')

  assert.equal(await readFile(path.join(dest, 'README.md'), 'utf8'), '# Loja\n')
  assert.equal(git(dest, 'log', '-1', '--format=%s'), 'Initial commit')
  assert.equal(git(dest, 'remote'), '')

  const taken = fakeGithub(422)

  await rm(dest, { recursive: true, force: true })
  const existsResult = await startFromScratch(
    'team',
    { name: 'Loja', repoName: 'loja-app', github: { owner: 'acme', isPublic: false } },
    context(root, { remoteUrl: remoteUrl(temp), fetch: taken.fetchImpl }),
  )

  assert.deepEqual(existsResult, { fullName: null, branch: 'main', error: { kind: 'exists' } })
})

test('starts a local folder without GitHub and refuses bad names, broad folders and non-empty destinations', async (t) => {
  const { root } = await workspace(t)

  const local = await startFromScratch(
    'team',
    { name: 'Loja', repoName: 'loja-app' },
    context(root),
  )

  assert.deepEqual(local, { fullName: null, branch: 'main' })
  assert.equal(git(path.join(root, 'loja-app'), 'log', '-1', '--format=%s'), 'Initial commit')
  assert.equal(git(path.join(root, 'loja-app'), 'remote'), '')

  for (const repoName of ['..', '.', '../evil', '--upload-pack=x', '-x', 'bad/name', '', '.git'])
    await assert.rejects(
      () => startFromScratch('team', { name: 'Loja', repoName }, context(root)),
      /Invalid repository name|not empty/,
    )
  await assert.rejects(
    () => startFromScratch('team', { name: 'Loja', repoName: 'x' }, context(os.homedir())),
    /Choose a folder/,
  )
  await assert.rejects(
    () => startFromScratch('team', { name: 'Loja', repoName: 'x' }, context('relative')),
    /Invalid project directory/,
  )
  assert.equal(await exists(path.join(root, '..', 'evil')), false)
  const kept = path.join(root, 'kept')

  await mkdir(kept, { recursive: true })
  await writeFile(path.join(kept, 'keep.txt'), 'mine\n')
  await assert.rejects(
    () => startFromScratch('team', { name: 'Loja', repoName: 'kept' }, context(root)),
    /not empty/,
  )
  assert.equal(await readFile(path.join(kept, 'keep.txt'), 'utf8'), 'mine\n')
})

test('publishes a local folder, commits pending changes and keeps the token out of argv and config', async (t) => {
  const { temp, root } = await workspace(t)
  const dest = await localRepo(root, 'my-app')
  const bare = await bareRepo(temp, 'acme', 'my-app')
  const { calls, fetchImpl } = fakeGithub(201, 'acme/my-app')

  await writeFile(path.join(dest, 'new.txt'), 'new\n')
  const originalPath = process.env.PATH ?? ''
  const bin = path.join(temp, 'bin')
  const log = path.join(temp, 'argv.log')

  await mkdir(bin)
  const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
  const wrapper = path.join(bin, 'git')

  await writeFile(wrapper, `#!/bin/sh\nprintf '%s\\n' "$@" >> '${log}'\nexec '${realGit}' "$@"\n`)
  await chmod(wrapper, 0o755)
  process.env.PATH = `${bin}:${originalPath}`
  let result

  try {
    result = await publishLocal(
      'team',
      { name: 'my-app', owner: 'acme', isPublic: false },
      context(root, { remoteUrl: remoteUrl(temp), fetch: fetchImpl }),
    )
  } finally {
    process.env.PATH = originalPath
  }

  assert.deepEqual(result, { fullName: 'acme/my-app', branch: 'main' })
  assert.equal(git(dest, 'log', '-1', '--format=%s'), 'Initial commit')
  assert.equal(git(dest, 'ls-files', 'new.txt'), 'new.txt')
  assert.match(calls[0].url, /\/orgs\/acme\/repos$/)
  assert.deepEqual(calls[0].body, { name: 'my-app', private: true, auto_init: false })
  assert.equal(git(bare, 'rev-parse', 'refs/heads/main'), git(dest, 'rev-parse', 'HEAD'))
  const argv = await readFile(log, 'utf8')

  assert.ok(!argv.includes(TOKEN))
  assert.match(argv, /push/)
  assert.ok(!(await readFile(path.join(dest, '.git', 'config'), 'utf8')).includes(TOKEN))
})

test('refuses a folder with an unsafe hook before running status', async (t) => {
  const { temp, root } = await workspace(t)
  const dest = await localRepo(root, 'hooked')
  const marker = path.join(temp, 'marker')
  const { fetchImpl } = fakeGithub(201, 'acme/hooked')

  git(dest, 'config', 'hook.post-index-change.command', `touch '${marker}'`)
  await assert.rejects(
    () =>
      publishLocal(
        'team',
        { name: 'hooked', owner: 'acme', isPublic: false },
        context(root, { remoteUrl: remoteUrl(temp), fetch: fetchImpl }),
      ),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'unsafe-config',
  )
  assert.equal(await exists(marker), false)
  assert.equal(await exists(path.join(temp, 'remotes', 'acme', 'hooked.git')), false)
})

test('refuses secret files in the working tree, in a new commit and in history', async (t) => {
  const { temp, root } = await workspace(t)
  const { fetchImpl } = fakeGithub(201, 'acme/secret-app')

  const dirty = await localRepo(root, 'dirty', 'clean')

  await writeFile(path.join(dirty, '.env'), 'SECRET=1\n')
  await assert.rejects(
    () =>
      publishLocal(
        'team',
        { name: 'dirty', owner: 'acme', isPublic: false },
        context(root, { remoteUrl: remoteUrl(temp), fetch: fetchImpl }),
      ),
    (error: unknown) => {
      assert.ok(error instanceof GithubGitError)
      assert.equal(error.kind, 'secret-files')
      assert.deepEqual(error.files, ['.env'])

      return true
    },
  )
  assert.equal(git(dirty, 'status', '--porcelain'), '?? .env')
  assert.equal(git(dirty, 'log', '--format=%s'), 'base')
  assert.equal(await exists(path.join(temp, 'remotes', 'acme', 'dirty.git')), false)

  const tracked = await localRepo(root, 'tracked', 'clean')

  await writeFile(path.join(tracked, '.env'), 'SECRET=1\n')
  git(tracked, 'add', '.env')
  git(tracked, 'commit', '-m', 'Add env')
  await assert.rejects(
    () =>
      publishLocal(
        'team',
        { name: 'tracked', owner: 'acme', isPublic: false },
        context(root, { remoteUrl: remoteUrl(temp), fetch: fetchImpl }),
      ),
    (error: unknown) =>
      error instanceof GithubGitError &&
      error.kind === 'secret-files' &&
      error.files?.includes('.env') === true,
  )

  const history = await localRepo(root, 'history', 'clean')

  await writeFile(path.join(history, '.env'), 'SECRET=1\n')
  git(history, 'add', '.env')
  git(history, 'commit', '-m', 'Add env')
  git(history, 'rm', '.env')
  git(history, 'commit', '-m', 'Remove env')
  await assert.rejects(
    () =>
      publishLocal(
        'team',
        { name: 'history', owner: 'acme', isPublic: false },
        context(root, { remoteUrl: remoteUrl(temp), fetch: fetchImpl }),
      ),
    (error: unknown) =>
      error instanceof GithubGitError &&
      error.kind === 'secret-files' &&
      error.files?.includes('.env') === true,
  )
})

test('checks every path in history, whatever its name or the length of the list', async (t) => {
  const { temp, root } = await workspace(t)
  const { fetchImpl, calls } = fakeGithub(201, 'acme/long-app')
  const publish = (name: string) =>
    publishLocal(
      'team',
      { name, owner: 'acme', isPublic: false },
      context(root, { remoteUrl: remoteUrl(temp), fetch: fetchImpl }),
    )
  const refused = (file: string) => (error: unknown) => {
    assert.ok(error instanceof GithubGitError)
    assert.equal(error.kind, 'secret-files')
    assert.deepEqual(error.files, [file])

    return true
  }
  const accented = await localRepo(root, 'accented')

  await mkdir(path.join(accented, 'configuração'))
  await writeFile(path.join(accented, 'configuração', '.env'), 'SECRET=1\n')
  git(accented, 'add', '.')
  git(accented, 'commit', '-m', 'Add env')
  git(accented, 'rm', '-r', 'configuração')
  git(accented, 'commit', '-m', 'Remove env')
  await assert.rejects(() => publish('accented'), refused('configuração/.env'))

  const merged = await localRepo(root, 'merged')

  const startMerge = (branch: string) => {
    git(merged, 'switch', '-c', branch)
    git(merged, 'commit', '--allow-empty', '-m', branch)
    git(merged, 'switch', 'main')
    git(merged, 'merge', '--no-ff', '--no-commit', branch)
  }

  startMerge('adds')
  await writeFile(path.join(merged, '.env'), 'SECRET=1\n')
  git(merged, 'add', '.')
  git(merged, 'commit', '--no-edit')
  startMerge('removes')
  git(merged, 'rm', '.env')
  git(merged, 'commit', '--no-edit')
  await assert.rejects(() => publish('merged'), refused('.env'))

  const long = await localRepo(root, 'long')

  await writeFile(path.join(long, '.env'), 'SECRET=1\n')
  git(long, 'add', '.')
  git(long, 'commit', '-m', 'Add env')
  git(long, 'rm', '.env')
  git(long, 'commit', '-m', 'Remove env')
  await longHistory(long)
  await assert.rejects(() => publish('long'), refused('.env'))
  assert.equal(calls.length, 0)

  const clean = await localRepo(root, 'long-app')

  await longHistory(clean)
  const bare = await bareRepo(temp, 'acme', 'long-app')

  assert.deepEqual(await publish('long-app'), { fullName: 'acme/long-app', branch: 'main' })
  assert.equal(git(bare, 'rev-parse', 'refs/heads/main'), git(clean, 'rev-parse', 'HEAD'))
})

test('refuses a folder with an origin, a rebase in progress, bad names and folders outside the root', async (t) => {
  const { temp, root } = await workspace(t)
  const { fetchImpl } = fakeGithub(201, 'acme/other')
  const sent = await localRepo(root, 'sent')

  git(sent, 'remote', 'add', 'origin', 'https://github.com/acme/sent.git')
  await assert.rejects(
    () =>
      publishLocal(
        'team',
        { name: 'sent', owner: 'acme', isPublic: false },
        context(root, { remoteUrl: remoteUrl(temp), fetch: fetchImpl }),
      ),
    (error: unknown) =>
      error instanceof GithubGitError &&
      error.kind === 'has-origin' &&
      error.message === 'This folder already sends to another place.',
  )
  assert.equal(
    git(sent, 'config', '--get', 'remote.origin.url'),
    'https://github.com/acme/sent.git',
  )

  const rebasing = await localRepo(root, 'rebasing', 'base')
  const feature = path.join(root, 'feature')

  git(rebasing, 'checkout', '-b', 'feature')
  await writeFile(path.join(rebasing, 'readme.txt'), 'feature\n')
  git(rebasing, 'commit', '-am', 'feature')
  git(rebasing, 'checkout', 'main')
  await writeFile(path.join(rebasing, 'readme.txt'), 'main\n')
  git(rebasing, 'commit', '-am', 'main')
  git(rebasing, 'checkout', 'feature')
  try {
    git(rebasing, 'rebase', 'main')
  } catch {
    // Conflict leaves the rebase in progress.
  }
  await assert.rejects(
    () =>
      publishLocal(
        'team',
        { name: 'rebasing', owner: 'acme', isPublic: false },
        context(root, { remoteUrl: remoteUrl(temp), fetch: fetchImpl }),
      ),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'unavailable',
  )
  assert.equal(await exists(feature), false)

  for (const name of ['..', '.', '../evil', '--upload-pack=x', '-x', 'bad/name', ''])
    await assert.rejects(
      () =>
        publishLocal(
          'team',
          { name, owner: 'acme', isPublic: false },
          context(root, { remoteUrl: remoteUrl(temp), fetch: fetchImpl }),
        ),
      /Invalid repository name/,
    )
  await assert.rejects(
    () =>
      publishLocal(
        'team',
        { name: 'not-a-repo', owner: 'acme', isPublic: false },
        context(root, { remoteUrl: remoteUrl(temp), fetch: fetchImpl }),
      ),
    /unavailable|Git repository/,
  )
  await assert.rejects(
    () =>
      publishLocal(
        'team',
        { name: 'my-app', owner: 'acme', isPublic: false },
        context(os.homedir(), { remoteUrl: remoteUrl(temp), fetch: fetchImpl }),
      ),
    /Choose a folder/,
  )
})

test('lists only immediate Git folders that are not on GitHub', async (t) => {
  const { temp, root } = await workspace(t)
  const marker = path.join(temp, 'unsafe-marker')

  await localRepo(root, 'local')
  const remote = await localRepo(root, 'remote')
  const otherRemote = await localRepo(root, 'other-remote')
  const unsafe = await localRepo(root, 'unsafe')
  const plain = path.join(root, 'plain')

  await mkdir(plain, { recursive: true })
  git(remote, 'remote', 'add', 'origin', 'https://github.com/acme/remote.git')
  git(otherRemote, 'remote', 'add', 'origin', 'https://gitlab.com/acme/other.git')
  git(unsafe, 'config', 'hook.post-index-change.command', `touch '${marker}'`)

  assert.deepEqual(await listLocalRepos(root), [
    { name: 'local', branch: 'main' },
    { name: 'other-remote', branch: 'main' },
  ])
  assert.equal(await exists(marker), false)
  assert.deepEqual(await listLocalRepos(path.join(root, 'missing')), [])
})
