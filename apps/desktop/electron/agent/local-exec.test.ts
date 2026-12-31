// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import { test } from 'node:test'

import { TASKKILL_TIMEOUT_MS } from '../main/local-runtime/process-tree.ts'

import { runLocalCommand } from './local-exec.ts'

import type { ChildProcess } from 'node:child_process'

// #7065: on Windows local_exec ended a command's tree with its own taskkill spawn, which
// had no time limit. It now uses taskkillTree, as stopping openab does (#6720).
test('on Windows, a timed-out command ends its tree through taskkillTree', async (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')
  const systemRoot = process.env.SystemRoot
  const command = Object.assign(new EventEmitter(), {
    pid: 4242,
    stdout: Object.assign(new EventEmitter(), { destroy: t.mock.fn() }),
    stderr: Object.assign(new EventEmitter(), { destroy: t.mock.fn() }),
  })
  const spawns: [string, readonly string[]][] = []
  const taskkills: [string, readonly string[], { timeout?: number }][] = []

  t.mock.method(childProcess, 'spawn', (file: string, args: readonly string[]) => {
    spawns.push([file, args])

    return command as unknown as ChildProcess
  })
  t.mock.method(
    childProcess,
    'execFile',
    (file: string, args: readonly string[], opts: { timeout?: number }) => {
      taskkills.push([file, args, opts])

      return new EventEmitter() as ChildProcess
    },
  )
  syncBuiltinESMExports()
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' })
  process.env.SystemRoot = 'C:\\Windows'
  t.after(() => {
    if (platform) Object.defineProperty(process, 'platform', platform)
    if (systemRoot === undefined) delete process.env.SystemRoot
    else process.env.SystemRoot = systemRoot
    t.mock.restoreAll()
    syncBuiltinESMExports()
  })

  const result = runLocalCommand('ping -n 300 127.0.0.1', { timeoutMs: 50 })

  await new Promise((resolve) => setTimeout(resolve, 200))
  assert.deepEqual(
    spawns,
    [['cmd.exe', ['/d', '/s', '/c', '"ping -n 300 127.0.0.1"']]],
    'taskkill was spawned',
  )
  assert.deepEqual(
    taskkills.map(([file, args]) => [file, args]),
    [['C:\\Windows\\System32\\taskkill.exe', ['/pid', '4242', '/T', '/F']]],
  )
  assert.equal(taskkills[0]?.[2].timeout, TASKKILL_TIMEOUT_MS, 'taskkill ran without a time limit')
  command.emit('exit', 1, null)
  const { exitCode, stderr } = await result

  assert.equal(exitCode, 1)
  assert.match(stderr, /timed out/)
})

test('an invalid spawn settles as an error and releases its diagnostic registration', async () => {
  const result = await runLocalCommand('bad\u0000command')

  assert.equal(result.exitCode, 1)
  assert.match(result.stderr, /null bytes/)
})

test(
  'abort stops only the commands for that session and clears their diagnostic grants',
  {
    skip: process.platform === 'win32',
    timeout: 10_000,
  },
  async () => {
    const { abortClientTools } = await import('./local-exec.ts')
    const { localDiagnostics } = await import('../local-diagnostics/service.ts')
    const owner = {}
    let ran!: () => void
    const didRun = new Promise<void>((resolve) => {
      ran = resolve
    })
    const stop = localDiagnostics.subscribe(owner, ({ type, state }) => {
      if (type === 'port-conflict' && state.conflict?.port === 53081) ran()
    })

    try {
      const running = runLocalCommand(
        "printf '%s\\n' 'listen EADDRINUSE: address already in use 127.0.0.1:53081' >&2; sleep 5",
        {
          sessionId: 'stop-test',
        },
      )
      const separate = runLocalCommand("printf '%s' other", { sessionId: 'other-test' })

      await didRun
      abortClientTools('stop-test')
      assert.match((await running).stderr, /stopped by user/)
      assert.equal((await separate).stdout, 'other')
    } finally {
      stop()
      localDiagnostics.pageGone(owner)
    }
  },
)
