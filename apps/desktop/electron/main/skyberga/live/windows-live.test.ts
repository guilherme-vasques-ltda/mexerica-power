// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withMicrophonePermission } from './live-audio.ts'
import { permitsLive } from './live-preferences.ts'

test('Windows Live requires the preview, the same cloud choice and permission', async (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')
  const preview = process.env.MEXERICA_SKYBERGA_WINDOWS_LIVE

  assert.ok(platform)
  t.after(() => {
    Object.defineProperty(process, 'platform', platform)
    if (preview === undefined) delete process.env.MEXERICA_SKYBERGA_WINDOWS_LIVE
    else process.env.MEXERICA_SKYBERGA_WINDOWS_LIVE = preview
  })
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' })
  const config = {
    provider: 'gemini_live',
    credentialSource: 'cloud',
    voiceEnabled: true,
    videoEnabled: false,
    maxFps: 0,
  } as const
  const prefs = {
    enabled: true,
    liveConsent: true,
    liveConfig: config,
  } as Parameters<typeof permitsLive>[1]

  delete process.env.MEXERICA_SKYBERGA_WINDOWS_LIVE
  assert.equal(permitsLive(config, prefs), false)
  process.env.MEXERICA_SKYBERGA_WINDOWS_LIVE = '1'
  assert.equal(permitsLive(config, prefs), true)
  assert.equal(permitsLive(config, { ...prefs, liveConsent: false }), false)
  assert.equal(permitsLive({ ...config, videoEnabled: true, maxFps: 1 }, prefs), false)
  const own = { ...config, credentialSource: 'byok' as const }

  assert.equal(permitsLive(own, { ...prefs, liveConfig: own }), false)
  let status = 'denied'
  const open = withMicrophonePermission(
    {
      getMediaAccessStatus: () => status,
      askForMediaAccess: () => assert.fail('no macOS prompt'),
    },
    async () => {
      throw new Error('browser asks for access')
    },
  )
  const mic = () => open(new AbortController().signal, {} as never)

  await assert.rejects(mic(), { code: 'live_mic_permission_denied' })
  status = 'not-determined'
  await assert.rejects(mic(), /browser asks for access/)
})
