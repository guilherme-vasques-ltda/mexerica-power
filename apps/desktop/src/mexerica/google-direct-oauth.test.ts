import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  canConfigureDirectGoogle,
  canConnectGoogle,
  canOpenGoogleAuthorization,
} from './google-direct-oauth.ts'

describe('Google connection status', () => {
  const legacy = { clientId: 'saved-client', composio: false }

  it('does not enable direct OAuth on a missing or false capability', () => {
    assert.equal(canConfigureDirectGoogle(legacy), false)
    assert.equal(canConfigureDirectGoogle({ ...legacy, directOAuth: false }), false)
    assert.equal(canConnectGoogle(legacy), false)
    assert.equal(
      canOpenGoogleAuthorization('https://accounts.google.com/o/oauth2/v2/auth', legacy),
      false,
    )
  })

  it('still connects through Composio with an older server response', () => {
    const client = { ...legacy, composio: true }

    assert.equal(canConnectGoogle(client), true)
    assert.equal(canOpenGoogleAuthorization('https://example.com/link', client), true)
  })

  it('allows a configured direct client only with affirmative support', () => {
    const client = { ...legacy, directOAuth: true }

    assert.equal(canConfigureDirectGoogle(client), true)
    assert.equal(canConnectGoogle(client), true)
    assert.equal(
      canOpenGoogleAuthorization('https://accounts.google.com/o/oauth2/v2/auth', client),
      true,
    )
  })
})
