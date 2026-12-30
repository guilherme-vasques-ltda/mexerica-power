import { afterEach, beforeEach, expect, test } from 'bun:test'

import {
  attachDebugger,
  detachDebugger,
  isAttached,
  setAttachCheck,
} from '../src/background/debugger-hub'

const g = globalThis as unknown as { chrome?: unknown }
const previousChrome = g.chrome
let calls: string[] = []
let allowed = true
let onAttach = () => {}

beforeEach(() => {
  calls = []
  allowed = true
  onAttach = () => {}
  g.chrome = {
    debugger: {
      attach: async () => {
        calls.push('attach')
        onAttach()
      },
      detach: async () => {
        calls.push('detach')
      },
    },
  }
  setAttachCheck(async () => allowed)
})

afterEach(() => {
  setAttachCheck(async () => true)
  g.chrome = previousChrome
})

test('an allowed tab is attached once', async () => {
  await attachDebugger(901)
  await attachDebugger(901)
  expect(calls).toEqual(['attach'])
  expect(isAttached(901)).toBe(true)
})

test('a tab that is not allowed is never attached', async () => {
  allowed = false
  await expect(attachDebugger(902)).rejects.toThrow()
  expect(calls).toEqual([])
  expect(isAttached(902)).toBe(false)
})

test('a tab that stops being allowed while attaching is released', async () => {
  onAttach = () => {
    allowed = false
  }
  await expect(attachDebugger(903)).rejects.toThrow()
  expect(calls).toEqual(['attach', 'detach'])
  expect(isAttached(903)).toBe(false)
})

test('recovers an attachment kept by this extension after the worker restarts', async () => {
  onAttach = () => {
    throw new Error('Another debugger is already attached to the tab with id: 905.')
  }
  await attachDebugger(905)
  expect(isAttached(905)).toBe(true)
  await detachDebugger(905)
  expect(calls).toEqual(['attach', 'detach'])
})

test('does not claim a target when Chromium refuses to attach', async () => {
  onAttach = () => {
    throw new Error('Cannot attach to this target.')
  }
  await expect(attachDebugger(906)).rejects.toThrow('Cannot attach to this target.')
  await detachDebugger(906)
  expect(isAttached(906)).toBe(false)
  expect(calls).toEqual(['attach'])
})

test('an ordinary detach failure does not satisfy a simultaneous confirmed detach', async () => {
  const debug = (g.chrome as { debugger: Record<string, unknown> }).debugger
  const native = Promise.withResolvers<void>()

  await attachDebugger(907)
  debug.detach = () => {
    calls.push('detach')

    return native.promise
  }
  debug.getTargets = async () => [{ tabId: 907, attached: true }]
  const ordinary = detachDebugger(907)
  const verified = detachDebugger(907, true).catch((error: unknown) => error)

  native.reject(new Error('Injected detach failure.'))
  await ordinary
  expect(await verified).toMatchObject({ message: 'Injected detach failure.' })
  expect(isAttached(907)).toBe(true)
  expect(calls).toEqual(['attach', 'detach'])
})

test('the developer tools of the person do not keep a tab from being let go', async () => {
  const debug = (g.chrome as { debugger: Record<string, unknown> }).debugger

  debug.getTargets = async () => [{ tabId: 904, attached: true }]
  debug.detach = async () => {
    throw new Error('Debugger is not attached to the tab with id: 904.')
  }
  await detachDebugger(904, true)
  debug.detach = async () => {
    throw new Error('Something else went wrong.')
  }
  await expect(detachDebugger(904, true)).rejects.toThrow('Something else')
})
