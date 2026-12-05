import assert from 'node:assert/strict'
import { test } from 'node:test'

import { localizedServerError } from './serverErrors.ts'

const REFUSED = 'Temporary email addresses are not accepted. Use another email address.'

test('a refused temporary email reads in the language of the app', () => {
  assert.equal(localizedServerError('disposable_email_not_allowed', REFUSED), REFUSED)
})

test('any other backend error keeps the backend text', () => {
  assert.equal(
    localizedServerError('otp_invalid', 'Incorrect or expired code'),
    'Incorrect or expired code',
  )
  assert.equal(localizedServerError(undefined, 'HTTP 500'), 'HTTP 500')
})

test('a voice refusal reads by its code, never by the text that came with it', () => {
  assert.equal(
    localizedServerError('voice_key_invalid', 'The provider did not accept this key'),
    'The provider did not accept this key.',
  )
})
