import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { once } from 'node:events'
import fs from 'node:fs/promises'
import { createServer } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { macGitArgs, runMacWorkspaceCommand } from './workspace-command-mac.ts'

test('parses only the local Git laboratory operations', () => {
  assert.deepEqual(macGitArgs('git init'), ['init', '--template='])
  assert.deepEqual(macGitArgs('git add -- src/prova.txt'), ['add', '--', 'src/prova.txt'])
  assert.deepEqual(macGitArgs('git diff --cached -- src/prova.txt'), [
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--cached',
    '--',
    'src/prova.txt',
  ])
  for (const command of [
    'git add .',
    'git add ../fora',
    'git add -- /fora',
    'git add -- .GiT/config',
    'git add -- $(open)',
    'git add -- -A',
    'git add -- *.txt',
    'git add "a b"',
    'git add prova; open .',
    'git diff\nopen .',
    'git init\n',
    'git diff --ext-diff',
    'git push',
    'git -c core.hooksPath=. init',
    'git init --template=.',
    'open .',
    'setsid /bin/bash',
  ]) {
    assert.throws(() => macGitArgs(command), { message: 'WORKSPACE_COMMAND_REFUSED' })
  }
})

test(
  'Linux: exercise the same Git arguments without Git user configuration',
  {
    skip: process.platform !== 'linux',
  },
  async (t) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mac-command-args-'))

    t.after(() => fs.rm(root, { recursive: true, force: true }))
    const home = path.join(root, 'home')

    await fs.mkdir(home)
    await fs.writeFile(path.join(root, 'prova.txt'), 'local only\n')
    const run = (command: string) =>
      execFileSync(
        '/usr/bin/git',
        [
          '--no-pager',
          '--literal-pathspecs',
          '-c',
          'init.defaultBranch=main',
          ...macGitArgs(command),
        ],
        {
          cwd: root,
          encoding: 'utf8',
          env: {
            HOME: home,
            LANG: 'C',
            GIT_CONFIG_NOSYSTEM: '1',
            GIT_CONFIG_GLOBAL: '/dev/null',
            GIT_ALLOW_PROTOCOL: '',
            GIT_DIR: '.git',
            GIT_WORK_TREE: '.',
          },
        },
      )

    run('git init')
    run('git add prova.txt')
    assert.match(run('git diff --cached'), /^\+local only$/m)
  },
)

test(
  'is unavailable on non-Darwin platforms without opening a helper',
  {
    skip: process.platform === 'darwin',
  },
  async () => {
    await assert.rejects(
      runMacWorkspaceCommand(
        {
          root: '/unused',
          command: 'git init',
          timeoutMs: 1000,
          signal: new AbortController().signal,
        },
        { file: '/nonexistent', sha256: '0'.repeat(64) },
      ),
      { message: 'WORKSPACE_COMMAND_UNAVAILABLE' },
    )
  },
)

const gitHelperPath = process.env.MEXERICA_TEST_MAC_COMMAND
const probeHelperPath = process.env.MEXERICA_TEST_MAC_COMMAND_PROBE
const skip = process.platform !== 'darwin' || !gitHelperPath || !probeHelperPath

async function waitForWorker(file: string) {
  for (let i = 0; i < 200; i++) {
    const pid = Number(await fs.readFile(file, 'utf8').catch(() => '0'))

    if (pid) return pid
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  assert.fail('Probe did not report a worker PID')
}

async function fixture(
  helperFile: string | undefined,
  t: { after: (fn: () => Promise<void>) => void },
) {
  assert.ok(helperFile)
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'mac-command-test-'))

  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const root = path.join(dir, 'project')

  await fs.mkdir(root, { mode: 0o700 })
  const { dev, ino } = await fs.stat(root, { bigint: true })
  const expected = [root, String(dev), String(ino)] as const
  const helper = {
    file: helperFile,
    sha256: createHash('sha256')
      .update(await fs.readFile(helperFile))
      .digest('hex'),
  }
  const input = { root, expected, timeoutMs: 10_000, signal: new AbortController().signal }

  return { dir, root, helper, input }
}

test(
  'Darwin: local init, add and diff; stale identity, symlinks and wrong hash refuse',
  { skip },
  async (t) => {
    const { dir, root, helper, input } = await fixture(gitHelperPath, t)

    await fs.writeFile(path.join(root, 'prova.txt'), 'local only\n')
    await assert.rejects(
      runMacWorkspaceCommand(
        { ...input, command: 'git init' },
        { ...helper, sha256: '0'.repeat(64) },
      ),
      { message: 'WORKSPACE_COMMAND_UNAVAILABLE' },
    )
    const alias = path.join(dir, 'alias')

    await fs.symlink(root, alias)
    await assert.rejects(
      runMacWorkspaceCommand(
        { ...input, root: alias, expected: undefined, command: 'git init' },
        helper,
      ),
      {
        message: 'WORKSPACE_COMMAND_REFUSED',
      },
    )
    await assert.rejects(
      runMacWorkspaceCommand(
        { ...input, expected: [root, input.expected[1], '0'], command: 'git init' },
        helper,
      ),
      {
        message: 'WORKSPACE_COMMAND_REFUSED',
      },
    )
    await assert.rejects(
      runMacWorkspaceCommand(
        {
          ...input,
          root: await fs.realpath(os.homedir()),
          expected: undefined,
          command: 'git init',
        },
        helper,
      ),
      { message: 'WORKSPACE_COMMAND_REFUSED' },
    )
    await assert.rejects(fs.stat(path.join(root, '.git')), { code: 'ENOENT' })
    for (const command of ['git init', 'git add -- prova.txt']) {
      assert.equal((await runMacWorkspaceCommand({ ...input, command }, helper)).exitCode, 0)
    }
    const diff = await runMacWorkspaceCommand(
      { ...input, command: 'git diff --cached -- prova.txt' },
      helper,
    )

    assert.equal(diff.exitCode, 0)
    assert.match(diff.stdout, /^\+local only$/m)
  },
)

test(
  'Darwin: laboratory policy blocks network, external files, executables and process creation',
  { skip },
  async (t) => {
    const { dir, root, helper, input } = await fixture(probeHelperPath, t)

    await fs.mkdir(path.join(root, '.git'))
    await fs.writeFile(path.join(dir, 'outside.txt'), 'synthetic fixture')
    await fs.symlink('../outside.txt', path.join(root, 'outside-link'))
    const local = await lookup('localhost', { family: 4 })
    const tcp = createServer((socket) => socket.destroy())
    const unix = createServer((socket) => socket.destroy())
    const tcpReady = once(tcp, 'listening')
    const unixReady = once(unix, 'listening')

    tcp.listen(0, local.address)
    unix.listen(path.join(dir, 'outside.sock'))
    t.after(() => {
      tcp.close()
      unix.close()
    })
    await Promise.all([tcpReady, unixReady])
    const address = tcp.address()

    assert.ok(address && typeof address !== 'string')
    await fs.writeFile(path.join(root, 'port'), String(address.port))
    const oldSentinel = process.env.MAC_COMMAND_TEST_SENTINEL

    process.env.MAC_COMMAND_TEST_SENTINEL = 'test-only'
    t.after(() => {
      if (oldSentinel === undefined) delete process.env.MAC_COMMAND_TEST_SENTINEL
      else process.env.MAC_COMMAND_TEST_SENTINEL = oldSentinel
    })
    const result = await runMacWorkspaceCommand({ ...input, command: 'git init' }, helper)

    assert.equal(result.exitCode, 0, result.stderr)
    assert.equal(result.stdout, 'isolated\n')
  },
)

test(
  'Darwin: cancel, deadline and output overflow terminate the only worker',
  { skip },
  async (t) => {
    const { root, helper, input } = await fixture(probeHelperPath, t)

    await fs.mkdir(path.join(root, '.git'))
    const pidFile = path.join(root, '.git', 'probe.pid')
    const control = new AbortController()
    const cancelled = assert.rejects(
      runMacWorkspaceCommand({ ...input, command: 'git add wait', signal: control.signal }, helper),
      { message: 'WORKSPACE_COMMAND_CANCELLED' },
    )
    let pid: number

    try {
      pid = await waitForWorker(pidFile)
    } finally {
      control.abort()
      await cancelled
    }
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
    await assert.rejects(
      runMacWorkspaceCommand({ ...input, command: 'git add wait', timeoutMs: 300 }, helper),
      { message: 'WORKSPACE_COMMAND_TIMEOUT' },
    )
    await assert.rejects(runMacWorkspaceCommand({ ...input, command: 'git add flood' }, helper), {
      message: 'WORKSPACE_COMMAND_OUTPUT_LIMIT',
    })
  },
)
