// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'

import { MobileSimulatorFailure } from './errors.ts'
import { ProcessRegistry } from './processes.ts'

import type { ChildProcess, SpawnOptions } from 'node:child_process'

class FakeChild extends EventEmitter {
  pid: number
  stdout = null
  stderr = null
  exitCode: number | null = null
  signalCode: NodeJS.Signals | null = null
  receivedArgs: string[] = []

  constructor(pid: number, args: string[] = []) {
    super()
    this.pid = pid
    this.receivedArgs = args
  }

  kill() {
    return true
  }

  ref() {
    return this
  }

  unref() {
    return this
  }
}

function setup(failSpawn = false) {
  let nextPid = 100
  const children: FakeChild[] = []
  const terminated: FakeChild[] = []
  const starts: { file: string; args: string[]; options: SpawnOptions }[] = []
  const spawnProcess = (file: string, args: string[], options: SpawnOptions) => {
    if (failSpawn) throw new Error('spawn failed')
    const child = new FakeChild(nextPid++, args)

    children.push(child)
    starts.push({ file, args, options })

    return child as unknown as ChildProcess
  }
  const terminate = (child: ChildProcess) => {
    terminated.push(child as unknown as FakeChild)

    return Promise.resolve()
  }
  const registry = new ProcessRegistry(spawnProcess, terminate)

  return { registry, children, terminated, starts }
}

test('tracks spawned emulator processes by PID and stops one by key', async () => {
  const { registry, children, terminated, starts } = setup()

  assert.equal(
    registry.start(
      { file: 'emulator', args: ['-avd', 'Pixel_8_API_35', '-no-snapshot-save'] },
      {
        ownerId: 'owner-a',
        key: 'avd:Pixel_8_API_35',
      },
    ),
    true,
  )
  assert.equal(
    registry.start(
      { file: 'emulator', args: ['-avd', 'Pixel_8_API_35'] },
      {
        ownerId: 'owner-a',
        key: 'avd:Pixel_8_API_35',
      },
    ),
    false,
  )
  assert.deepEqual(starts[0]?.args, ['-avd', 'Pixel_8_API_35', '-no-snapshot-save'])
  assert.equal(starts[0]?.options.shell, false)
  assert.equal(registry.hasKey('avd:Pixel_8_API_35'), true)
  assert.deepEqual(registry.activePids(), [100])
  assert.equal(await registry.stopKey('avd:Pixel_8_API_35'), true)
  assert.deepEqual(terminated, [children[0]])
  assert.deepEqual(registry.activePids(), [])
  assert.equal(await registry.stopKey('avd:Pixel_8_API_35'), false)
})

test('release kills only processes owned by that conversation or tab', async () => {
  const { registry, children, terminated } = setup()

  registry.start(
    { file: 'emulator', args: ['-avd', 'one'] },
    { ownerId: 'owner-a', key: 'avd:one' },
  )
  registry.start(
    { file: 'emulator', args: ['-avd', 'two'] },
    { ownerId: 'owner-b', key: 'avd:two' },
  )
  registry.start(
    { file: 'emulator', args: ['-avd', 'three'] },
    { ownerId: 'owner-a', key: 'avd:three' },
  )
  assert.equal(await registry.release('owner-a'), 2)
  assert.deepEqual(terminated, [children[0], children[2]])
  assert.deepEqual(registry.activePids(), [101])
  assert.equal(await registry.release('owner-a'), 0)
  assert.equal(await registry.release('owner-b'), 1)
  assert.deepEqual(registry.activePids(), [])
})

test('quit stops every process and forgets exited children without leaking entries', async () => {
  const { registry, children, terminated } = setup()

  registry.start({ file: 'emulator', args: ['-avd', 'one'] }, { ownerId: 'a', key: 'avd:one' })
  registry.start({ file: 'emulator', args: ['-avd', 'two'] }, { ownerId: 'b', key: 'avd:two' })
  children[0]?.emit('exit', 0, null)
  assert.deepEqual(registry.activePids(), [101])
  assert.equal(await registry.stopAll(), 1)
  assert.deepEqual(terminated, [children[1]])
  assert.deepEqual(registry.activePids(), [])
  assert.equal(await registry.stopAll(), 0)
})

test('spawn failures map to failed and leave no registry entry', () => {
  const throwing = setup(true).registry

  assert.throws(
    () => throwing.start({ file: 'emulator', args: [] }, { ownerId: 'a', key: 'avd:x' }),
    (error: unknown) => error instanceof MobileSimulatorFailure && error.code === 'failed',
  )
  assert.deepEqual(throwing.activePids(), [])
  const noPidRegistry = new ProcessRegistry(
    () => {
      const child = new FakeChild(0)

      child.pid = undefined as unknown as number
      queueMicrotask(() => child.emit('error', new Error('ENOENT')))

      return child as unknown as ChildProcess
    },
    () => Promise.resolve(),
  )

  assert.throws(
    () => noPidRegistry.start({ file: 'emulator', args: [] }, { ownerId: 'a', key: 'avd:x' }),
    (error: unknown) => error instanceof MobileSimulatorFailure && error.code === 'failed',
  )
  assert.deepEqual(noPidRegistry.activePids(), [])
})

test('keeps a process in the registry when killing fails so a later stop retries', async () => {
  let attempts = 0
  const ended: FakeChild[] = []
  const child = new FakeChild(200)
  const registry = new ProcessRegistry(
    () => child as unknown as ChildProcess,
    (current) => {
      attempts += 1
      if (attempts === 1) return Promise.reject(new Error('still alive'))
      ended.push(current as unknown as FakeChild)

      return Promise.resolve()
    },
  )

  registry.start({ file: 'emulator', args: ['-avd', 'one'] }, { ownerId: 'a', key: 'avd:one' })
  await assert.rejects(
    registry.stopKey('avd:one'),
    (error: unknown) => error instanceof MobileSimulatorFailure && error.code === 'failed',
  )
  assert.deepEqual(registry.activePids(), [200])
  assert.equal(registry.hasKey('avd:one'), true)
  assert.equal(await registry.stopKey('avd:one'), true)
  assert.equal(attempts, 2)
  assert.deepEqual(ended, [child])
  assert.deepEqual(registry.activePids(), [])
})
