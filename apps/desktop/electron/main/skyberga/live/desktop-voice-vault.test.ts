// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import { test } from 'node:test'

test('macOS suspension and resume both invalidate the consent and never request media', async (t) => {
  const powerMonitor = new EventEmitter()
  const revoked: boolean[] = []
  const pauses: string[] = []

  t.mock.module('electron', {
    namedExports: { powerMonitor, BrowserWindow: class {}, session: {} },
  })
  t.mock.module('./voice-vault.ts', {
    namedExports: {
      createVoiceVault: () => ({
        connect: () => assert.fail('power events must never connect'),
        prepare: () => assert.fail('power events must never prepare'),
        invalidate: (immediate = false) => revoked.push(immediate),
      }),
    },
  })
  const { desktopVoiceVault } = await import('./desktop-voice-vault.ts')
  const config = {
    provider: 'openai_live',
    credentialSource: 'voice_connection',
    voiceEnabled: true,
    videoEnabled: false,
    maxFps: 0,
  }
  const live = () => ({
    snapshot: () => ({ config }),
    suspend: (reason: string) => pauses.push(reason),
  })
  const voice = desktopVoiceVault(
    {} as Parameters<typeof desktopVoiceVault>[0],
    live as unknown as Parameters<typeof desktopVoiceVault>[1],
  )

  powerMonitor.emit('suspend')
  powerMonitor.emit('resume')
  assert.deepEqual(revoked, [true, true])
  assert.deepEqual(pauses, ['user_interrupted', 'user_interrupted'])
  voice.dispose()
  assert.equal(powerMonitor.listenerCount('suspend') + powerMonitor.listenerCount('resume'), 0)
})
