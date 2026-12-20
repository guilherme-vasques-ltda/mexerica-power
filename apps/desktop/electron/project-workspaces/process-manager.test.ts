// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'

import { rememberVaultValue } from '../../../runtime/image/mexerica/vault-mask.mjs'

import { commandOutputMask } from './output-mask.ts'
import { ProcessManager } from './process-manager.ts'
import { closedCircuit } from './restart-policy.ts'

import type { RunConfig } from './process-manager.ts'
import type { ChildProcess, SpawnOptions } from 'node:child_process'

class Child extends EventEmitter {
  stdout = new PassThrough()
  stderr = new PassThrough()
}

function fixture(
  mask: ConstructorParameters<typeof ProcessManager>[0] = () => (_, text) => text ?? '',
) {
  let now = 0
  const children: Child[] = []
  const starts: { file: string; args: string[]; options: SpawnOptions }[] = []
  const stopped: ChildProcess[] = []
  const manager = new ProcessManager(
    mask,
    () => now,
    (file, args, options) => {
      const child = new Child()

      starts.push({ file, args, options })
      children.push(child)

      return child as unknown as ChildProcess
    },
    (child) => {
      stopped.push(child)

      return Promise.resolve()
    },
  )
  let circuit = closedCircuit()
  const config: RunConfig = {
    key: 'one',
    workspace: '/authorized/one',
    scope: 'account-a',
    commandId: 'frontend',
    projectKey: 'project',
    keepRunning: true,
    prepare: () =>
      Promise.resolve({
        executable: '/opt/bin/pnpm',
        args: ['dev', 'literal & argument'],
        cwd: '/authorized/one/apps',
        env: { PATH: '/opt/bin' },
      }),
    load: () => circuit,
    save: (next) => {
      circuit = next
    },
  }

  return {
    manager,
    config,
    children,
    starts,
    stopped,
    time: (value: number) => {
      now = value
    },
  }
}

test('spawns with separate arguments, deduplicates starts and isolates worktree instances', async () => {
  const { manager, config, children, starts, stopped } = fixture()

  await Promise.all([manager.start(config), manager.start(config), manager.start(config, 'auto')])
  assert.equal(starts.length, 1)
  assert.deepEqual(starts[0].args, ['dev', 'literal & argument'])
  assert.equal(starts[0].options.shell, false)
  assert.equal(starts[0].options.cwd, '/authorized/one/apps')
  children[0].emit('spawn')
  assert.equal(manager.snapshot(config).state, 'running')
  const other = { ...config, key: 'two', workspace: '/authorized/two' }

  await manager.start(other)
  children[1].emit('spawn')
  await manager.stopKey(config.key)
  assert.equal(manager.snapshot(config).state, 'stopped')
  assert.equal(manager.snapshot(other).state, 'running')
  assert.equal(stopped.length, 1)
  await manager.stopMatching((run) => run.scope === config.scope, true)
  assert.equal(stopped.length, 2)
  assert.deepEqual(manager.output(other.key, 0), [])
})

test('coalesces spawn errors and refuses automatic retries for permanent preparation failures', async () => {
  const { manager, config, children, starts } = fixture()

  await manager.start(config)
  children[0].emit('error', new Error('spawn failed'))
  children[0].emit('exit', 1)
  children[0].emit('close', 1, null)
  assert.equal(manager.snapshot(config).state, 'failed')
  assert.equal(manager.active(() => true).length, 0)
  const invalid = { ...config, prepare: () => Promise.reject(new Error('Invalid directory')) }

  await manager.start(invalid, 'restart')
  assert.equal(starts.length, 1)
  assert.equal(manager.snapshot(invalid).state, 'failed')
})

test('three scheduled restarts survive state reads, then a zero exit opens a durable circuit', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { manager, config, time, children, starts } = fixture()

  await manager.start(config)
  for (const [index, [exitAt, wait]] of [
    [1000, 1000],
    [3000, 2000],
    [6000, 4000],
  ].entries()) {
    time(exitAt)
    children[index].emit('close', 0, null)
    assert.equal(manager.snapshot(config).state, 'restarting')
    assert.equal(manager.snapshot(config).retryAt, exitAt + wait)
    time(exitAt + wait)
    t.mock.timers.tick(wait)
    await Promise.resolve()
  }
  time(11_000)
  children[3].emit('close', 0, null)
  assert.equal(manager.snapshot(config).state, 'circuit-open')
  const reopened = new ProcessManager(() => (_, text) => text ?? '')

  assert.equal(reopened.snapshot(config).state, 'circuit-open')
  await reopened.start(config, 'auto')
  assert.equal(reopened.snapshot(config).state, 'circuit-open')
  await manager.start(config, 'restart')
  assert.equal(starts.length, 5)
  assert.deepEqual(config.load(), closedCircuit())
  await manager.stopMatching(() => true)
})

test('manual stop during backoff cancels retries and prevents remount autostart', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { manager, config, children, starts } = fixture()

  await manager.start(config, 'auto')
  children[0].emit('close', 1, null)
  await manager.stopKey(config.key)
  t.mock.timers.tick(5000)
  await manager.start(config, 'auto')
  assert.equal(starts.length, 1)
  assert.deepEqual(config.load(), closedCircuit())
})

test('replays bounded output and masks Vault values split across fragments', async (t) => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'mep-masks-'))

  t.after(() => rm(tmp, { recursive: true, force: true }))
  const file = path.join(tmp, 'vault.json')
  const secret = 'fixture-token-abcdef'

  rememberVaultValue(file, 'fixture', secret)
  const { manager, config, children } = fixture(() => commandOutputMask(file))
  const run = { ...config, keepRunning: false }

  await manager.start(run)
  children[0].stdout.write(`before ${secret.slice(0, 9)}`)
  children[0].stderr.write(`${secret.slice(9)} after`)
  children[0].emit('close', 0, null)
  const output = manager.output(run.key, 0)

  assert.match(output.map((chunk) => chunk.text).join(''), /before \[vault:fixture\] after/)
  assert.deepEqual(manager.output(run.key, output.at(-1)!.cursor), [])
  assert.equal(manager.snapshot(run).state, 'exited')

  const fresh = fixture()

  await fresh.manager.start(fresh.config)
  for (let i = 0; i < 30; i++) fresh.children[0].stdout.write('x'.repeat(65_536))
  const limited = fresh.manager.output(fresh.config.key, 0)

  assert.ok(limited[0].cursor > 1)
  assert.ok(limited.reduce((sum, item) => sum + Buffer.byteLength(item.text), 0) <= 1024 * 1024)
  await fresh.manager.stopMatching(() => true)
})

test(
  'stops the actual child process on logout',
  { skip: process.platform === 'win32' },
  async (t) => {
    const fake = fixture()
    const manager = new ProcessManager(() => (_, text) => text ?? '')
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'mep-process-'))
    const { writeFile } = await import('node:fs/promises')
    const script = path.join(tmp, 'wait.cjs')

    t.after(() => rm(tmp, { recursive: true, force: true }))
    await writeFile(script, 'setInterval(() => {}, 1000)\n')
    const config = {
      ...fake.config,
      prepare: () =>
        Promise.resolve({ executable: process.execPath, args: [script], cwd: tmp, env: {} }),
    }

    await manager.start(config)
    t.after(() => manager.stopMatching(() => true))
    const pid = manager.snapshot(config).pid

    assert.ok(pid)
    await manager.stopMatching((run) => run.scope === config.scope, true)
    assert.throws(() => process.kill(pid, 0), /ESRCH/)
  },
)

test('a destroyed requesting window cannot spawn after asynchronous preparation', async () => {
  const { manager, config, starts } = fixture()

  await manager.start(config, 'manual', () => {
    throw new Error('Page navigated')
  })
  assert.equal(starts.length, 0)
  assert.equal(manager.snapshot(config).state, 'failed')
})

test(
  'settles when a detached descendant keeps its inherited stdout open',
  {
    skip: process.platform === 'win32',
    timeout: 8000,
  },
  async (t) => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'mep-inherited-pipe-'))
    const { readFile, writeFile } = await import('node:fs/promises')
    const { setTimeout: delay } = await import('node:timers/promises')
    const script = path.join(tmp, 'leader.cjs')
    const pidfile = path.join(tmp, 'descendant.pid')
    const { config } = fixture()
    const manager = new ProcessManager(() => (_, text) => text ?? '')
    const command = {
      ...config,
      keepRunning: false,
      prepare: () =>
        Promise.resolve({
          executable: process.execPath,
          args: [script, pidfile],
          cwd: tmp,
          env: {},
        }),
    }

    t.after(async () => {
      const pid = Number(await readFile(pidfile, 'utf8').catch(() => ''))

      if (Number.isSafeInteger(pid) && pid > 0) {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {
          /* Fixture may have exited already. */
        }
      }
      await manager.stopMatching(() => true)
      await rm(tmp, { recursive: true, force: true })
    })
    await writeFile(
      script,
      [
        "const child = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 15000)'], {",
        "  detached: true, stdio: ['ignore', process.stdout, process.stderr],",
        '})',
        "require('node:fs').writeFileSync(process.argv[2], String(child.pid))",
        'child.unref()',
      ].join('\n'),
    )

    await manager.start(command)
    for (let attempt = 0; attempt < 100 && manager.active(() => true).length; attempt++) {
      await delay(20)
    }
    assert.equal(manager.snapshot(command).state, 'exited')
    assert.ok(Number(await readFile(pidfile, 'utf8')) > 0)
    await manager.stopKey(command.key)
    assert.equal(manager.snapshot(command).state, 'stopped')
  },
)

test('a failed stop releases its child and exposes a failed state for recovery', async () => {
  const { config } = fixture()
  const manager = new ProcessManager(
    () => (_, text) => text ?? '',
    Date.now,
    () => new Child() as unknown as ChildProcess,
    () => Promise.reject(new Error('Stop expired')),
  )

  await manager.start(config)
  await assert.rejects(manager.stopKey(config.key), /Stop expired/)
  assert.equal(manager.snapshot(config).state, 'failed')
  assert.equal(manager.active(() => true).length, 0)
  await manager.start(config, 'restart')
  assert.equal(manager.snapshot(config).state, 'starting')
  await assert.rejects(manager.stopKey(config.key), /Stop expired/)
})
