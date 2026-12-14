import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

import { runWorkspaceCommand } from './workspace-command-run.ts'

const linux = process.platform === 'linux' && process.arch === 'x64'
const namespaceAvailable =
  linux &&
  process.getuid?.() !== 0 &&
  spawnSync(
    '/usr/bin/unshare',
    [
      '--user',
      '--map-current-user',
      '--pid',
      '--fork',
      '--kill-child=SIGKILL',
      '--net',
      '--mount-proc',
      '--',
      '/bin/true',
    ],
    { env: {}, stdio: 'ignore', timeout: 3_000 },
  ).status === 0
const requiresNamespace = {
  skip: namespaceAvailable ? false : 'requires unprivileged Linux namespaces',
}

async function inFixture(check: (root: string) => Promise<void>) {
  const root = await fs.mkdtemp(path.join(await fs.realpath(tmpdir()), 'workspace-command-test-'))

  try {
    await check(root)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
}

function fixtureEnv(name: string, value: string | undefined) {
  if (value === undefined) Reflect.deleteProperty(process.env, name)
  else process.env[name] = value
}

function run(
  root: string,
  command: string,
  timeoutMs = 5_000,
  signal = new AbortController().signal,
) {
  return runWorkspaceCommand({ root, command, timeoutMs, signal })
}

test(
  'refuses noncanonical roots and symlinks without running the command',
  { skip: !linux },
  async () => {
    await inFixture(async (root) => {
      const nested = path.join(root, 'nested')

      await fs.mkdir(nested)
      await fs.symlink(nested, path.join(root, 'link'))
      await fs.mkdir(path.join(nested, 'child'))

      for (const candidate of [
        `${root}/nested/..`,
        `${root}/nested/`,
        `${root}//nested`,
        `${root}/link`,
        `${root}/link/child`,
        `${root}/missing`,
      ]) {
        await assert.rejects(run(candidate, 'printf ran > marker'), {
          message: 'WORKSPACE_COMMAND_REFUSED',
        })
      }
      assert.deepEqual((await fs.readdir(nested)).sort(), ['child'])
      assert.deepEqual((await fs.readdir(root)).sort(), ['link', 'nested'])
    })
  },
)

test(
  'refuses invalid options and an already aborted signal without echoing input',
  { skip: !linux },
  async () => {
    await inFixture(async (root) => {
      for (const [command, timeout] of [
        ['', 5_000],
        ['x'.repeat(1_001), 5_000],
        ['printf ran > marker\0', 5_000],
        ['printf ran > marker', Number.NaN],
        ['printf ran > marker', 0],
      ] as const) {
        await assert.rejects(run(root, command, timeout), { message: 'WORKSPACE_COMMAND_REFUSED' })
      }
      const revoked = new AbortController()

      revoked.abort('private fixture reason')
      await assert.rejects(run(root, 'printf ran > marker', 5_000, revoked.signal), {
        message: 'WORKSPACE_COMMAND_CANCELLED',
      })
      const invalid = {
        root,
        command: 'printf ran > marker',
        timeoutMs: 5_000,
        signal: new AbortController().signal,
        shell: true,
      }

      await assert.rejects(runWorkspaceCommand(invalid), { message: 'WORKSPACE_COMMAND_REFUSED' })
      assert.deepEqual(await fs.readdir(root), [])
    })
  },
)

test('fails closed without namespaces', { skip: namespaceAvailable }, async () => {
  await inFixture(async (root) => {
    await assert.rejects(run(root, 'printf ran > marker'), {
      message: 'WORKSPACE_COMMAND_UNAVAILABLE',
    })
    assert.deepEqual(await fs.readdir(root), [])
  })
})

test(
  'runs Bash in the pinned root with a fresh private bounded HOME',
  requiresNamespace,
  async () => {
    await inFixture(async (root) => {
      await fs.writeFile(path.join(root, 'input'), 'fixture')
      await fs.writeFile(path.join(root, 'startup'), 'printf startup-loaded > leaked\n')
      const previousFixture = process.env.WORKSPACE_COMMAND_TEST_FIXTURE
      const previousBashEnv = process.env.BASH_ENV

      fixtureEnv('WORKSPACE_COMMAND_TEST_FIXTURE', 'synthetic')
      fixtureEnv('BASH_ENV', path.join(root, 'startup'))

      try {
        assert.deepEqual(
          await run(
            root,
            `test -z "\${WORKSPACE_COMMAND_TEST_FIXTURE+x}\${BASH_ENV+x}" || exit 90
test "$PATH:$LANG:$TERM" = '/usr/bin:/bin:C:dumb' || exit 90
test -O . && test "$EUID" != 0 || exit 90
test "$(/usr/bin/stat -c %a "$HOME")" = 700 || exit 90
printf stale > "$HOME/once" || exit 90
/usr/bin/dd if=/dev/zero of="$HOME/large" bs=1048576 count=9 status=none 2>/dev/null; result=$?
test "$result" = 1 && test -s "$HOME/large" || exit 90
IFS= read -r value < input || test -n "$value"
printf '%s' "$value"
printf 'synthetic stderr' >&2
exit 7`,
          ),
          { stdout: 'fixture', stderr: 'synthetic stderr', exitCode: 7 },
        )
        assert.deepEqual(await run(root, 'test ! -e "$HOME/once" && printf clean'), {
          stdout: 'clean',
          stderr: '',
          exitCode: 0,
        })
        assert.deepEqual((await fs.readdir(root)).sort(), ['input', 'startup'])
      } finally {
        fixtureEnv('WORKSPACE_COMMAND_TEST_FIXTURE', previousFixture)
        fixtureEnv('BASH_ENV', previousBashEnv)
      }
    })
  },
)

test('keeps the selected directory after its name is replaced', requiresNamespace, async (t) => {
  await inFixture(async (root) => {
    const selected = path.join(root, 'selected')
    const moved = path.join(root, 'moved')

    await fs.mkdir(selected)
    const readlink = fs.readlink
    const check = t.mock.method(fs, 'readlink', async (source: string) => {
      const name = await readlink(source)

      if (name === selected) {
        await fs.rename(selected, moved)
        await fs.mkdir(selected)
      }

      return name
    })

    try {
      assert.deepEqual(await run(selected, 'printf pinned > marker'), {
        stdout: '',
        stderr: '',
        exitCode: 0,
      })
      assert.equal(await fs.readFile(path.join(moved, 'marker'), 'utf8'), 'pinned')
      assert.deepEqual(await fs.readdir(selected), [])
    } finally {
      check.mock.restore()
    }
  })
})

test(
  'stops on either output ceiling rather than collecting unbounded data',
  requiresNamespace,
  async () => {
    await inFixture(async (root) => {
      for (const redirect of ['', ' >&2']) {
        await assert.rejects(run(root, `/usr/bin/yes fixture${redirect}`), {
          message: 'WORKSPACE_COMMAND_OUTPUT_LIMIT',
        })
      }
    })
  },
)

const detached =
  `/usr/bin/setsid /bin/bash --noprofile --norc -c 'printf ready > ready; /usr/bin/sleep 3; printf lost > escaped' &\n` +
  `until test -f ready; do /usr/bin/sleep 0.01; done`

for (const reason of ['completion', 'timeout', 'revocation'] as const) {
  test(`kills a setsid descendant on ${reason}`, requiresNamespace, async () => {
    await inFixture(async (root) => {
      const controller = new AbortController()
      const command = reason === 'completion' ? detached : `${detached}\nwait`
      const invocation = run(root, command, reason === 'timeout' ? 1_500 : 5_000, controller.signal)
      const outcome = invocation.then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      )

      if (reason === 'revocation') {
        for (let i = 0; i < 100; i++) {
          if (
            await fs.stat(path.join(root, 'ready')).then(
              () => true,
              () => false,
            )
          )
            break
          await sleep(15)
        }
        await fs.access(path.join(root, 'ready'))
        controller.abort('synthetic revocation')
      }
      const result = await outcome

      if (reason === 'completion') {
        assert.deepEqual(result, { value: { stdout: '', stderr: '', exitCode: 0 } })
      } else {
        assert.ok('error' in result && result.error instanceof Error)
        assert.equal(
          result.error.message,
          reason === 'timeout' ? 'WORKSPACE_COMMAND_TIMEOUT' : 'WORKSPACE_COMMAND_CANCELLED',
        )
      }
      await fs.access(path.join(root, 'ready'))
      await sleep(3_100)
      assert.deepEqual(await fs.readdir(root), ['ready'])
    })
  })
}
