// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable sonarjs/no-os-command-from-path */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'

import { GithubGitError } from '../github-git/network.ts'
import { Worktrees } from '../../project-workspaces/worktrees.ts'
import { commitIdentity } from './commit-identity.ts'
import { publishPreview, publishStep } from './publish.ts'

import type { TestContext } from 'node:test'

const guard = () => {}
const TOKEN = 'ghs_secret_token_1382'
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()

async function fixture(
  t: TestContext,
  options: { localIdentity?: boolean; origin?: string | null; subfolder?: boolean } = {},
) {
  const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-publish-')))
  const root = path.join(temp, 'source')
  const bare = path.join(temp, 'remote.git')
  const directory = path.join(temp, 'app-data', 'scope')

  t.after(() => rm(temp, { recursive: true, force: true }))
  await mkdir(root)
  git(root, 'init', '-b', 'main')
  if (options.localIdentity !== false) {
    git(root, 'config', 'user.name', 'Worktree Test')
    git(root, 'config', 'user.email', 'worktree-test@example.invalid')
  }
  await writeFile(path.join(root, 'readme.txt'), 'base\n')
  const projectPath = options.subfolder ? path.join(root, 'site') : root

  if (options.subfolder) {
    await mkdir(projectPath)
    await writeFile(path.join(projectPath, 'index.txt'), 'site\n')
  }
  git(root, 'add', '.')
  git(
    root,
    ...(options.localIdentity === false
      ? ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid']
      : []),
    'commit',
    '-m',
    'base',
  )
  if (options.origin !== null)
    git(root, 'remote', 'add', 'origin', options.origin ?? 'https://github.com/acme/app.git')
  execFileSync('git', ['init', '--bare', bare], { stdio: 'ignore' })
  const store = new Worktrees(directory)
  const project = await store.authorize(projectPath, guard)
  const record = await store.create(
    {
      projectId: project.id,
      sessionId: randomUUID(),
      runtimeId: 'local-runtime',
      branchSlug: 'task',
    },
    guard,
  )

  return { temp, root, bare, store, record, directory, project }
}

function context(
  store: Worktrees,
  options: {
    bare?: string
    fetch?: typeof fetch
    token?: string
    coAuthor?: { name: string; email: string } | null
    owner?: string
  } = {},
) {
  const owner = options.owner ?? 'acme'

  return {
    account: {
      epoch: 0,
      api: 'https://example.invalid',
      userId: 'user',
      token: 'session-token',
      signal: new AbortController().signal,
    },
    teamId: 'team',
    store,
    guard: () => {},
    assertWorkspaceAvailable: () => {},
    allowProtocol: 'file',
    ...(options.bare ? { remoteUrl: pathToFileURL(options.bare).href } : {}),
    ...(options.fetch ? { fetch: options.fetch } : {}),
    github: {
      installation: async (_account: unknown, _team: string, requestedOwner: string) =>
        requestedOwner.toLowerCase() === owner.toLowerCase()
          ? { installationId: 42, accountLogin: owner }
          : null,
      token: async () => ({
        token: options.token ?? TOKEN,
        expiresAt: null,
        commitCoAuthor: options.coAuthor ?? null,
      }),
    },
  }
}

async function confirmCommit(
  ctx: ReturnType<typeof context>,
  input: { id: string; step: 'commit'; message: string },
) {
  const preview = await publishPreview(ctx, input.id)

  return publishStep(ctx, { ...input, selection: preview.selection })
}

function approvedTarget(record: { worktreeRoot: string }) {
  return { expectedHead: git(record.worktreeRoot, 'rev-parse', 'HEAD'), expectedTarget: 'acme/app' }
}

test('preview separates saved commits, selected files and newer local edits without writing', async (t) => {
  const { store, record, bare } = await fixture(t, { origin: null })
  const root = record.worktreeRoot
  const selected = path.join(root, 'catálogo.txt')

  await writeFile(path.join(root, 'readme.txt'), 'already saved\n')
  git(root, 'commit', '-am', 'Save the first change')
  await writeFile(selected, 'selected version\n')
  git(root, 'add', 'catálogo.txt')
  await writeFile(selected, 'later draft\n')
  await writeFile(path.join(root, 'draft.txt'), 'local only\n')
  const index = git(root, 'rev-parse', '--path-format=absolute', '--git-path', 'index')
  const staged = git(root, 'show', ':catálogo.txt')
  const head = git(root, 'rev-parse', 'HEAD')
  const indexBefore = await readFile(index)
  const preview = await publishPreview(context(store, { bare }), record.id)

  assert.equal(preview.savedCount, 1)
  assert.equal(preview.fileCount, 1)
  assert.deepEqual(preview.files, ['catálogo.txt'])
  assert.equal(preview.draftCount, 2)
  assert.deepEqual(await readFile(index), indexBefore)
  assert.equal(git(root, 'rev-parse', 'HEAD'), head)
  assert.equal(git(root, 'show', ':catálogo.txt'), staged)
  assert.equal(await readFile(selected, 'utf8'), 'later draft\n')
  assert.equal(git(bare, 'for-each-ref'), '')
})

test('sending refuses an unconfirmed commit or a changed destination even if the commit matches', async (t) => {
  const { store, record, root, bare } = await fixture(t)
  const ctx = context(store, { bare })

  await writeFile(path.join(record.worktreeRoot, 'catalogue.txt'), 'example\n')
  await confirmCommit(ctx, { id: record.id, step: 'commit', message: 'Prepare catalogue' })
  const expectedHead = git(record.worktreeRoot, 'rev-parse', 'HEAD')
  const unchangedRemote = () => assert.equal(git(bare, 'for-each-ref'), '')
  const changed = (error: unknown) =>
    error instanceof GithubGitError && error.kind === 'selection-changed'

  await assert.rejects(
    publishStep(ctx, { id: record.id, step: 'push', expectedTarget: 'acme/app' }),
    changed,
  )
  unchangedRemote()
  git(root, 'remote', 'set-url', 'origin', 'https://github.com/acme/another-copy.git')
  await assert.rejects(
    publishStep(ctx, { id: record.id, step: 'push', expectedHead, expectedTarget: 'acme/app' }),
    changed,
  )
  unchangedRemote()
})

test('commits local changes with the local identity, signoff and no changes stays clean', async (t) => {
  const { store, record } = await fixture(t, { origin: null })
  const ctx = context(store)

  await writeFile(path.join(record.workspacePath, 'feature.txt'), 'hello\n')
  const result = await confirmCommit(ctx, {
    id: record.id,
    step: 'commit',
    message: '  Add feature  ',
  })

  assert.match(result.sha ?? '', /^[a-f0-9]{40}$/)
  assert.equal(
    git(record.worktreeRoot, 'log', '-1', '--format=%s|%an|%ae|%cn|%ce'),
    'Add feature|Worktree Test|worktree-test@example.invalid|Worktree Test|worktree-test@example.invalid',
  )
  assert.doesNotMatch(git(record.worktreeRoot, 'log', '-1', '--format=%B'), /Signed-off-by/)
  assert.equal((await store.readStatus(record)).dirty, false)
  assert.equal((await store.readStatus(record)).ahead, 1)
  assert.deepEqual(
    await confirmCommit(ctx, { id: record.id, step: 'commit', message: 'Nothing new' }),
    { sha: null },
  )
  await assert.rejects(
    () => confirmCommit(ctx, { id: record.id, step: 'commit', message: '  ' }),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'invalid-message',
  )
  await writeFile(path.join(record.workspacePath, 'DCO.md'), 'Developer Certificate of Origin\n')
  await confirmCommit(ctx, { id: record.id, step: 'commit', message: 'Add signoff' })
  assert.match(
    git(record.worktreeRoot, 'log', '-1', '--format=%B'),
    /Signed-off-by: Worktree Test <worktree-test@example.invalid>/,
  )
})

test('falls back to the GitHub co-author identity when Git has none', async (t) => {
  const { temp, record } = await fixture(t, { localIdentity: false })
  const home = path.join(temp, 'home')
  const oldHome = process.env.HOME
  const oldXdg = process.env.XDG_CONFIG_HOME

  await mkdir(home)
  process.env.HOME = home
  process.env.XDG_CONFIG_HOME = path.join(home, '.config')
  try {
    const identity = await commitIdentity(record.worktreeRoot, () =>
      Promise.resolve({ name: 'Co Author', email: 'co-author@example.invalid' }),
    )

    assert.deepEqual(identity, {
      GIT_AUTHOR_NAME: 'Co Author',
      GIT_AUTHOR_EMAIL: 'co-author@example.invalid',
      GIT_COMMITTER_NAME: 'Co Author',
      GIT_COMMITTER_EMAIL: 'co-author@example.invalid',
    })
  } finally {
    if (oldHome === undefined) delete process.env.HOME
    else process.env.HOME = oldHome
    if (oldXdg === undefined) delete process.env.XDG_CONFIG_HOME
    else process.env.XDG_CONFIG_HOME = oldXdg
  }
})

test('blocks secret files and keeps the index without saving them', async (t) => {
  const { store, record } = await fixture(t)

  await writeFile(path.join(record.workspacePath, '.env'), 'SECRET_VALUE=1\n')
  await writeFile(path.join(record.workspacePath, 'feature.txt'), 'hello\n')
  await assert.rejects(
    () =>
      confirmCommit(context(store), {
        id: record.id,
        step: 'commit',
        message: 'Add files',
      }),
    (error: unknown) => {
      assert.ok(error instanceof GithubGitError)
      assert.equal(error.kind, 'secret-files')
      assert.deepEqual(error.files, ['.env'])
      assert.ok(!error.message.includes('SECRET_VALUE'))

      return true
    },
  )
  assert.equal(git(record.worktreeRoot, 'diff', '--cached', '--name-only'), '')
  assert.equal(await readFile(path.join(record.workspacePath, '.env'), 'utf8'), 'SECRET_VALUE=1\n')
  assert.equal(git(record.worktreeRoot, 'log', '--format=%s'), 'base')
})

test('refuses repositories with unsafe Git settings before writing', async (t) => {
  const keys = [
    'hook.pre-commit.command',
    'core.askPass',
    'http.proxy',
    'http.https://github.com/o/r.git.sslVerify',
    'url.x.insteadOf',
  ] as const

  for (const key of keys) {
    await t.test(key, async (subtest) => {
      const { temp, store, record } = await fixture(subtest)
      const marker = path.join(temp, 'marker')
      const script = path.join(temp, 'marker-script.sh')

      await writeFile(script, `#!/bin/sh\ntouch '${marker}'\n`)
      await chmod(script, 0o755)
      const values: Record<(typeof keys)[number], string> = {
        'hook.pre-commit.command': script,
        'core.askPass': script,
        'http.proxy': 'http://127.0.0.1:9',
        'http.https://github.com/o/r.git.sslVerify': 'false',
        'url.x.insteadOf': 'https://example.invalid/',
      }

      git(record.worktreeRoot, 'config', key, values[key])
      await writeFile(path.join(record.workspacePath, 'feature.txt'), 'hello\n')
      await assert.rejects(
        () => confirmCommit(context(store), { id: record.id, step: 'commit', message: 'Blocked' }),
        (error: unknown) => {
          assert.ok(error instanceof GithubGitError)
          assert.equal(error.kind, 'unsafe-config')

          return true
        },
      )
      await assert.rejects(() => readFile(marker, 'utf8'))
      assert.equal(git(record.worktreeRoot, 'status', '--porcelain'), '?? feature.txt')
      assert.equal(git(record.worktreeRoot, 'log', '--format=%s'), 'base')
    })
  }
})

test('refuses to push when an earlier commit contains a secret file', async (t) => {
  const { bare, store, record } = await fixture(t)

  await writeFile(path.join(record.workspacePath, '.env'), 'SECRET_VALUE=1\n')
  git(record.worktreeRoot, 'add', '.env')
  git(record.worktreeRoot, 'commit', '-m', 'Add env')
  await writeFile(path.join(record.workspacePath, 'later.txt'), 'later\n')
  git(record.worktreeRoot, 'add', 'later.txt')
  git(record.worktreeRoot, 'commit', '-m', 'Later')
  await assert.rejects(
    () =>
      publishStep(context(store, { bare }), {
        id: record.id,
        step: 'push',
        ...approvedTarget(record),
      }),
    (error: unknown) => {
      assert.ok(error instanceof GithubGitError)
      assert.equal(error.kind, 'secret-files')
      assert.deepEqual(error.files, ['.env'])

      return true
    },
  )
  assert.equal(git(bare, 'for-each-ref'), '')
})

test('refuses to push a removed secret file from a folder with an accented name', async (t) => {
  const { bare, store, record } = await fixture(t)

  await mkdir(path.join(record.workspacePath, 'configuração'))
  await writeFile(path.join(record.workspacePath, 'configuração', '.env'), 'SECRET_VALUE=1\n')
  git(record.worktreeRoot, 'add', '.')
  git(record.worktreeRoot, 'commit', '-m', 'Add env')
  git(record.worktreeRoot, 'rm', '-r', 'configuração')
  git(record.worktreeRoot, 'commit', '-m', 'Remove env')
  await assert.rejects(
    () =>
      publishStep(context(store, { bare }), {
        id: record.id,
        step: 'push',
        ...approvedTarget(record),
      }),
    (error: unknown) => {
      assert.ok(error instanceof GithubGitError)
      assert.equal(error.kind, 'secret-files')
      assert.deepEqual(error.files, ['configuração/.env'])

      return true
    },
  )
  assert.equal(git(bare, 'for-each-ref'), '')
})

test('looks at the files a merge adds, not the ones already in the base branch', async (t) => {
  const { root, bare, store, record } = await fixture(t)
  const push = () =>
    publishStep(context(store, { bare }), {
      id: record.id,
      step: 'push',
      ...approvedTarget(record),
    })

  await writeFile(path.join(root, '.env.local'), 'SECRET_VALUE=1\n')
  git(root, 'add', '.')
  git(root, 'commit', '-m', 'Base env')
  git(root, 'push', bare, 'main')
  await writeFile(path.join(record.workspacePath, 'feature.txt'), 'hello\n')
  git(record.worktreeRoot, 'add', '.')
  git(record.worktreeRoot, 'commit', '-m', 'Feature')
  git(record.worktreeRoot, 'merge', '--no-edit', 'main')
  await push()
  const published = git(bare, 'for-each-ref')

  await writeFile(path.join(root, 'later.txt'), 'later\n')
  git(root, 'add', '.')
  git(root, 'commit', '-m', 'Later')
  git(record.worktreeRoot, 'merge', '--no-commit', 'main')
  await writeFile(path.join(record.workspacePath, '.env'), 'SECRET_VALUE=1\n')
  git(record.worktreeRoot, 'add', '.env')
  git(record.worktreeRoot, 'commit', '--no-edit')
  await assert.rejects(push, (error: unknown) => {
    assert.ok(error instanceof GithubGitError)
    assert.equal(error.kind, 'secret-files')
    assert.deepEqual(error.files, ['.env'])

    return true
  })
  assert.equal(git(bare, 'for-each-ref'), published)
})

test('looks at base branch commits the remote does not have yet', async (t) => {
  const { root, bare, store, record } = await fixture(t)
  const push = () =>
    publishStep(context(store, { bare }), {
      id: record.id,
      step: 'push',
      ...approvedTarget(record),
    })

  git(root, 'push', bare, 'main')
  await writeFile(path.join(root, '.env'), 'SECRET_VALUE=1\n')
  git(root, 'add', '.')
  git(root, 'commit', '-m', 'Base env')
  git(record.worktreeRoot, 'merge', 'main')
  const refused = (error: unknown) =>
    error instanceof GithubGitError &&
    error.kind === 'secret-files' &&
    error.files?.join() === '.env'

  await assert.rejects(push, refused)

  // The remote gets the commit and moves on to one this clone has only as origin/main.
  git(root, 'push', bare, 'main')
  git(root, 'update-ref', 'refs/remotes/origin/main', 'main')
  const ahead = git(
    bare,
    '-c',
    'user.name=Other',
    '-c',
    'user.email=other@example.invalid',
    'commit-tree',
    'main^{tree}',
    '-p',
    'main',
    '-m',
    'Ahead',
  )

  git(bare, 'update-ref', 'refs/heads/main', ahead)
  await push()
  assert.equal(
    git(bare, 'rev-parse', `refs/heads/${record.branch}`),
    git(record.worktreeRoot, 'rev-parse', 'HEAD'),
  )
})

test('cancelling before push preserves the commit saved by the previous step', async (t) => {
  const { store, record } = await fixture(t)

  await writeFile(path.join(record.workspacePath, 'feature.txt'), 'hello\n')
  const committed = await confirmCommit(context(store), {
    id: record.id,
    step: 'commit',
    message: 'Keep me',
  })
  const controller = new AbortController()

  controller.abort()
  await assert.rejects(
    () =>
      publishStep(
        context(store),
        { id: record.id, step: 'push', ...approvedTarget(record) },
        controller.signal,
      ),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'cancelled',
  )
  assert.equal(git(record.worktreeRoot, 'rev-parse', 'HEAD'), committed.sha)
  assert.equal(git(record.worktreeRoot, 'log', '-1', '--format=%s'), 'Keep me')
  assert.equal((await store.readStatus(record)).ahead, 1)
})

test('refuses to publish while a rebase is in progress', async (t) => {
  const { root, store, record } = await fixture(t)
  const file = path.join(record.workspacePath, 'readme.txt')

  await writeFile(file, 'worktree\n')
  git(record.worktreeRoot, 'commit', '-am', 'worktree')
  await writeFile(path.join(root, 'readme.txt'), 'main\n')
  git(root, 'commit', '-am', 'main')
  try {
    git(record.worktreeRoot, 'rebase', 'main')
  } catch {
    // The readme conflicts, leaving the rebase in progress.
  }
  assert.equal((await store.readStatus(record)).operation, 'rebase')
  await assert.rejects(
    () => confirmCommit(context(store), { id: record.id, step: 'commit', message: 'blocked' }),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'unavailable',
  )
})

test('rejects a non-fast-forward push and leaves the remote branch alone', async (t) => {
  const { root, bare, store, record } = await fixture(t)
  const ctx = context(store, { bare })

  await writeFile(path.join(record.workspacePath, 'feature.txt'), 'feature\n')
  await confirmCommit(ctx, { id: record.id, step: 'commit', message: 'Feature' })
  await writeFile(path.join(root, 'other.txt'), 'other\n')
  git(root, 'add', 'other.txt')
  git(root, 'commit', '-m', 'Other')
  git(root, 'push', bare, `HEAD:refs/heads/${record.branch}`)
  const before = git(bare, 'rev-parse', `refs/heads/${record.branch}`)

  await assert.rejects(
    () => publishStep(ctx, { id: record.id, step: 'push', ...approvedTarget(record) }),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'rejected',
  )
  assert.equal(git(bare, 'rev-parse', `refs/heads/${record.branch}`), before)
})

test('creates a pull request and reuses the open one, persisting its link', async (t) => {
  const { store, record, directory } = await fixture(t)
  const calls: { url: string; method: string }[] = []
  let open = false
  let remoteHead = ''
  const repo = { full_name: 'acme/app' }
  let posts = 0
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'

    calls.push({ url, method })
    const target = {
      head: { ref: record.branch, sha: remoteHead, repo },
      base: { ref: 'main', repo },
      state: 'open',
    }

    if (url.includes('/git/ref/heads/')) return Response.json({ object: { sha: remoteHead } })
    if (method === 'GET') {
      return new Response(
        JSON.stringify(
          open
            ? [
                {
                  html_url: 'https://github.com/acme/app/pull/7',
                  number: 7,
                  ...target,
                },
              ]
            : [],
        ),
        { status: 200 },
      )
    }
    posts++
    const payload = JSON.parse(String(init?.body)) as {
      title: string
      head: string
      base: string
      body: string
    }

    assert.equal(payload.title, 'Add review flow')
    assert.equal(payload.head, record.branch)
    assert.equal(payload.base, 'main')
    assert.match(payload.body, new RegExp(`Changes from ${record.branch}\\.`))
    assert.match(payload.body, /- Add review flow/)
    open = true

    return new Response(
      JSON.stringify({ html_url: 'https://github.com/acme/app/pull/7', number: 7, ...target }),
      { status: 201 },
    )
  }
  const ctx = context(store, { fetch: fetchImpl })

  await writeFile(path.join(record.workspacePath, 'feature.txt'), 'feature\n')
  await confirmCommit(ctx, { id: record.id, step: 'commit', message: 'Add review flow' })
  remoteHead = git(record.worktreeRoot, 'rev-parse', 'HEAD')
  const first = await publishStep(ctx, {
    id: record.id,
    step: 'review',
    ...approvedTarget(record),
    message: 'Add review flow\nDetails',
  })

  assert.deepEqual(first, { pullUrl: 'https://github.com/acme/app/pull/7', pullNumber: 7 })
  assert.equal(store.get(record.id).pullUrl, 'https://github.com/acme/app/pull/7')
  assert.equal(store.get(record.id).pullNumber, 7)
  const reopened = new Worktrees(directory).get(record.id)

  assert.equal(reopened.pullUrl, 'https://github.com/acme/app/pull/7')
  assert.equal(reopened.pullNumber, 7)
  const second = await publishStep(ctx, {
    id: record.id,
    step: 'review',
    ...approvedTarget(record),
    message: 'Another summary',
  })

  assert.deepEqual(second, first)
  const expectedHead = remoteHead

  remoteHead = 'a'.repeat(40)
  await assert.rejects(
    publishStep(ctx, { id: record.id, step: 'review', expectedHead, expectedTarget: 'acme/app' }),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'rejected',
  )
  assert.equal(posts, 1)
  assert.equal(calls.filter((call) => call.method === 'POST').length, 1)
  assert.match(calls[0].url, /\/repos\/acme\/app\/pulls\?head=acme%3A/)
})

test(
  'pushes to the remote and never puts the token in argv or error messages',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { temp, bare, store, record } = await fixture(t)
    const originalPath = process.env.PATH ?? ''
    const bin = path.join(temp, 'bin')
    const log = path.join(temp, 'argv.log')

    await mkdir(bin)
    const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
    const wrapper = path.join(bin, 'git')

    await writeFile(
      wrapper,
      `#!/bin/sh
printf '%s\\n' "$@" >> '${log}'
exec '${realGit}' "$@"
`,
    )
    await chmod(wrapper, 0o755)
    await writeFile(path.join(record.workspacePath, 'feature.txt'), 'feature\n')
    await confirmCommit(context(store), { id: record.id, step: 'commit', message: 'Feature' })
    process.env.PATH = `${bin}:${originalPath}`
    try {
      await publishStep(context(store, { bare, token: TOKEN }), {
        id: record.id,
        step: 'push',
        ...approvedTarget(record),
      })
      const argv = await readFile(log, 'utf8')

      assert.ok(!argv.includes(TOKEN))
      assert.match(argv, /push/)
      assert.equal(
        git(bare, 'rev-parse', `refs/heads/${record.branch}`),
        git(record.worktreeRoot, 'rev-parse', 'HEAD'),
      )
      await writeFile(log, '')
      await writeFile(
        wrapper,
        `#!/bin/sh
printf '%s\\n' "$@" >> '${log}'
case " $* " in
  *" push "*) echo "fatal: Authentication failed for https://x-access-token:${TOKEN}@github.com/acme/app.git" >&2; exit 1;;
esac
exec '${realGit}' "$@"
`,
      )
      await chmod(wrapper, 0o755)
      await assert.rejects(
        () =>
          publishStep(context(store, { bare, token: TOKEN }), {
            id: record.id,
            step: 'push',
            ...approvedTarget(record),
          }),
        (error: unknown) => {
          assert.ok(error instanceof GithubGitError)
          assert.equal(error.kind, 'auth')
          assert.ok(!error.message.includes(TOKEN))
          assert.ok(!error.message.includes('x-access-token'))
          assert.ok(!error.message.includes('fatal'))

          return true
        },
      )
      assert.ok(!(await readFile(log, 'utf8')).includes(TOKEN))
    } finally {
      process.env.PATH = originalPath
    }
  },
)

test('saves only the selected version of a file and leaves a later version and notes', async (t) => {
  const { store, record } = await fixture(t, { origin: null })
  const ctx = context(store)
  const root = record.worktreeRoot
  const file = path.join(root, 'readme.txt')
  const draft = path.join(root, 'other-draft.txt')

  await writeFile(file, 'version one\n')
  git(root, 'add', 'readme.txt')
  const preview = await publishPreview(ctx, record.id)

  assert.equal(preview.selection.scope, 'staged')
  assert.deepEqual(preview.files, ['readme.txt'])
  await writeFile(file, 'version two\n')
  await writeFile(draft, 'personal draft\n')
  await publishStep(ctx, {
    id: record.id,
    step: 'commit',
    message: 'Selected version',
    selection: preview.selection,
  })
  assert.equal(git(root, 'show', 'HEAD:readme.txt'), 'version one')
  assert.equal(git(root, 'diff', '--cached', '--name-only'), '')
  assert.equal(git(root, 'status', '--porcelain'), 'M readme.txt\n?? other-draft.txt')
  const reopened = await publishPreview(ctx, record.id)

  assert.equal(reopened.selection.scope, 'all')
  assert.equal(reopened.savedCount, 1)
  assert.ok(reopened.savedSelection)
  await publishStep(ctx, {
    id: record.id,
    step: 'commit',
    message: 'Existing only',
    selection: reopened.savedSelection,
  })
  assert.equal(await readFile(draft, 'utf8'), 'personal draft\n')
  assert.equal(git(root, 'show', 'HEAD:readme.txt'), 'version one')
})

test('changing the staged selection or an unselected-scope snapshot requires another preview', async (t) => {
  const { store, record } = await fixture(t, { origin: null })
  const ctx = context(store)
  const root = record.worktreeRoot
  const file = path.join(root, 'readme.txt')

  await writeFile(file, 'draft one\n')
  const all = await publishPreview(ctx, record.id)

  await writeFile(file, 'draft two\n')
  const changed = (error: unknown) =>
    error instanceof GithubGitError && error.kind === 'selection-changed'

  await assert.rejects(
    publishStep(ctx, { id: record.id, step: 'commit', message: 'All', selection: all.selection }),
    changed,
  )
  await assert.rejects(
    publishStep(ctx, { id: record.id, step: 'commit', message: 'No scope' }),
    changed,
  )
  git(root, 'add', 'readme.txt')
  const staged = await publishPreview(ctx, record.id)

  await writeFile(file, 'draft three\n')
  git(root, 'add', 'readme.txt')
  await assert.rejects(
    publishStep(ctx, {
      id: record.id,
      step: 'commit',
      message: 'Staged',
      selection: staged.selection,
    }),
    changed,
  )
  assert.equal(git(root, 'show', ':readme.txt'), 'draft three')
  assert.equal(git(root, 'show', 'HEAD:readme.txt'), 'base')
})

test('refusal and cancellation preserve the partial index and the working files', async (t) => {
  const { store, record } = await fixture(t, { origin: null })
  const ctx = context(store)
  const root = record.worktreeRoot
  const file = path.join(root, 'readme.txt')

  await writeFile(file, 'selected\n')
  await writeFile(path.join(root, '.env'), 'private data\n')
  git(root, 'add', 'readme.txt', '.env')
  await writeFile(file, 'keep editing\n')
  const preview = await publishPreview(ctx, record.id)
  const input = {
    id: record.id,
    step: 'commit',
    message: 'Selected',
    selection: preview.selection,
  } as const

  await assert.rejects(
    publishStep(ctx, input, AbortSignal.abort()),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'cancelled',
  )
  await assert.rejects(
    publishStep(ctx, input),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'secret-files',
  )
  assert.equal(git(root, 'show', ':readme.txt'), 'selected')
  assert.equal(git(root, 'show', ':.env'), 'private data')
  assert.equal(await readFile(file, 'utf8'), 'keep editing\n')
  assert.equal(git(root, 'show', 'HEAD:readme.txt'), 'base')
})

test('explicitly saving all changes is limited to the project folder', async (t) => {
  const { store, record } = await fixture(t, { subfolder: true, origin: null })
  const root = record.worktreeRoot
  const current = path.join(root, 'site', 'index.txt')
  const sibling = path.join(root, 'other', 'draft.txt')
  const ctx = context(store)

  await mkdir(path.dirname(sibling))
  await writeFile(sibling, 'sibling draft\n')
  await writeFile(current, 'site update\n')
  const preview = await publishPreview(ctx, record.id)

  assert.deepEqual(preview.files, ['site/index.txt'])
  assert.equal(preview.draftCount, 1)
  assert.equal(preview.selection.scope, 'all')
  await publishStep(ctx, {
    id: record.id,
    step: 'commit',
    message: 'Save project folder',
    selection: preview.selection,
  })
  assert.equal(git(root, 'diff', '--cached', '--name-only'), '')
  assert.equal(git(root, 'log', '-1', '--format=', '--name-only'), 'site/index.txt')
  assert.equal(await readFile(sibling, 'utf8'), 'sibling draft\n')
})

test('refuses a staged sibling at preview and at save without changing the index', async (t) => {
  const { store, record } = await fixture(t, { subfolder: true, origin: null })
  const ctx = context(store)
  const root = record.worktreeRoot
  const sibling = 'other/draft.txt'
  const samePrefix = 'site-notes.txt'

  await writeFile(path.join(root, 'site', 'index.txt'), 'site selection\n')
  git(root, 'add', '--', 'site/index.txt')
  const preview = await publishPreview(ctx, record.id)

  await mkdir(path.join(root, 'other'))
  await writeFile(path.join(root, sibling), 'sibling draft\n')
  await writeFile(path.join(root, samePrefix), 'root draft\n')
  git(root, 'add', '--', sibling, samePrefix)
  const indexBefore = git(root, 'write-tree')
  const outside = (error: unknown) =>
    error instanceof GithubGitError && error.kind === 'selection-outside-folder'

  await assert.rejects(publishPreview(ctx, record.id), outside)
  await assert.rejects(
    publishStep(ctx, {
      id: record.id,
      step: 'commit',
      message: 'Save only the project',
      selection: preview.selection,
    }),
    outside,
  )
  assert.equal(git(root, 'rev-parse', 'HEAD'), preview.head)
  assert.equal(git(root, 'write-tree'), indexBefore)
  assert.equal(git(root, 'show', ':site/index.txt'), 'site selection')
  assert.equal(git(root, 'show', `:${sibling}`), 'sibling draft')
  assert.equal(git(root, 'show', `:${samePrefix}`), 'root draft')

  git(root, 'restore', '--staged', '--', sibling, samePrefix)
  const checked = await publishPreview(ctx, record.id)

  assert.deepEqual(checked.files, ['site/index.txt'])
  await publishStep(ctx, {
    id: record.id,
    step: 'commit',
    message: 'Save only the project',
    selection: checked.selection,
  })
  assert.equal(git(root, 'log', '-1', '--format=', '--name-only'), 'site/index.txt')
  assert.equal(await readFile(path.join(root, sibling), 'utf8'), 'sibling draft\n')
  assert.equal(await readFile(path.join(root, samePrefix), 'utf8'), 'root draft\n')
})
