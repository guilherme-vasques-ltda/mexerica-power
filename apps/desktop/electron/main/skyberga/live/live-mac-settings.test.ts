// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import type { LivePauseReason } from '../../../../../../packages/skyberga/src/v1.4.ts'

const opened: unknown[][] = []

mock.module(new URL('../../mac-permissions.ts', import.meta.url).href, {
  namedExports: {
    askMacPermission: async (...args: unknown[]) => void opened.push(['ask', ...args]),
    openMacSoundPane: async (...args: unknown[]) => void opened.push(['sound', ...args]),
  },
})
const { createLiveMacSettings } = await import('./live-mac-settings.ts')

test('each pause opens only the System Settings list that solves it', async () => {
  let pause: LivePauseReason | null = null
  const open = createLiveMacSettings(() => pause, '/helper')

  for (const reason of [
    null,
    'protected_app',
    'audio_failed',
    'mic_permission',
    'mic_unavailable',
    'screen_permission',
  ] as const) {
    pause = reason
    await open()
  }
  assert.deepEqual(opened, [
    ['sound', 'microphone'],
    ['sound', 'input'],
    ['ask', 'screen', '/helper'],
  ])
})
