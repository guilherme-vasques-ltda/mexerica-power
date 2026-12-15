// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'

import { teardownOnQuit } from './quit-teardown.ts'

/**
 * Electron's quit as far as the teardown sees it: before-quit, then will-quit once every window
 * closed. A quit asked for before a prevented will-quit has finished dispatching is dropped.
 */
class FakeApp extends EventEmitter {
  exited = false
  windowRefusesToClose = false
  private quitting = false
  quit(): void {
    if (this.quitting) return
    if (this.prevented('before-quit') || this.windowRefusesToClose) return
    this.quitting = true
    if (!this.prevented('will-quit')) this.exited = true
    else
      setImmediate(() => {
        this.quitting = false
      })
  }
  private prevented(name: string): boolean {
    let prevented = false

    this.emit(name, {
      preventDefault: () => {
        prevented = true
      },
    })

    return prevented
  }
}

/** Lets a settled teardown's deferred quit run. */
async function nextTurns(): Promise<void> {
  for (let i = 0; i < 2; i++) await new Promise((resolve) => setImmediate(resolve))
}

test('a quit a window cancels leaves the runtime running', () => {
  const app = new FakeApp()
  let stopped = false

  teardownOnQuit(app as never, () => {
    stopped = true

    return Promise.resolve()
  })
  app.windowRefusesToClose = true
  app.quit()

  assert.equal(stopped, false)
  assert.equal(app.exited, false)
})

test('a quit that goes ahead exits only after the teardown settles', async () => {
  const app = new FakeApp()
  let finish: (() => void) | undefined

  teardownOnQuit(
    app as never,
    () =>
      new Promise<void>((resolve) => {
        finish = resolve
      }),
  )
  app.quit()
  assert.equal(app.exited, false)
  finish?.()
  await nextTurns()

  assert.equal(app.exited, true)
})

test('a teardown with nothing to wait for still exits (#4524)', async () => {
  const app = new FakeApp()

  teardownOnQuit(app as never, () => Promise.resolve())
  app.quit()
  await nextTurns()

  assert.equal(app.exited, true)
})

test('paused local descendants are resumed only when quit proceeds', async (t) => {
  const app = new FakeApp()
  const { LocalDiagnosticsService } = await import('../local-diagnostics/service.ts')
  const root = { pid: 43010, ppid: 1, birth: 'root', bornAt: 0, cpuMs: 0, name: 'sh' }
  const child = { ...root, pid: 43011, ppid: root.pid, birth: 'child', name: 'node' }
  const table = new Map([
    [root.pid, root],
    [child.pid, child],
  ])
  const signals: string[] = []
  let clock = 0
  const service = new LocalDiagnosticsService({
    system: {
      platform: 'linux',
      readPosix: (pid) => table.get(pid),
      list: () =>
        Promise.resolve(
          new Map([
            [root.pid, { ...root }],
            [child.pid, { ...child }],
          ]),
        ),
    },
    monotonic: () => clock,
    signal: (_pid, signal) => {
      signals.push(String(signal))

      return true
    },
  })
  const owner = {}

  t.after(() => service.dispose())
  t.mock.timers.enable({ apis: ['setTimeout'] })
  service.register({ pid: root.pid, source: 'terminal', owner })
  service.start()
  t.mock.timers.tick(1)
  await nextTurns()
  for (let i = 0; i < 5; i++) {
    child.cpuMs += 5_000
    clock += 5_000
    t.mock.timers.tick(5_000)
    await nextTurns()
  }
  const processId = service.state(owner).pressure.cpu[0]?.processId

  assert.ok(processId)
  teardownOnQuit(app as never, () => {
    service.dispose()

    return Promise.resolve()
  })
  const result = await service.action(
    owner,
    { processId, action: 'pause' },
    new AbortController().signal,
    () => Promise.resolve(true),
  )

  assert.deepEqual(result, { ok: true })
  app.windowRefusesToClose = true
  app.quit()
  assert.deepEqual(signals, ['SIGSTOP'])
  app.windowRefusesToClose = false
  app.quit()
  await nextTurns()
  assert.deepEqual(signals, ['SIGSTOP', 'SIGCONT'])
  assert.equal(app.exited, true)
})
