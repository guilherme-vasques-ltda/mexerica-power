import { afterEach, beforeEach, expect, test } from 'bun:test'

import { attachDebugger, isAttached, setAttachCheck } from '../src/background/debugger-hub'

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
