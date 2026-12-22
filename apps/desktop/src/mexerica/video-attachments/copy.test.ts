import assert from 'node:assert/strict'
import { test } from 'node:test'

import { videoConsentNotice } from '../../../shared/mexerica/video-attachment-copy.ts'

const translate = (key: string, vars?: Record<string, string | number>) =>
  key.replace('{provider}', String(vars?.provider ?? ''))

test('the consent notice names the recipient and separates the video sent from the local copy', () => {
  assert.equal(
    videoConsentNotice('native', translate, 'Google'),
    'Google will receive the full video, including audio if present. A copy will stay on this device.',
  )
  assert.equal(
    videoConsentNotice('frames', translate, 'OpenAI'),
    'OpenAI will receive only still images from the video, without audio. The original stays on this device.',
  )
  assert.equal(
    videoConsentNotice('omitted', translate),
    'Only the text will be sent. The video stays on this device.',
  )
})
