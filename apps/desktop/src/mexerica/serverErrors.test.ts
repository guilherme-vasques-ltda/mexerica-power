import assert from 'node:assert/strict'
import { test } from 'node:test'

import { errorLine, localizedServerError } from './serverErrors.ts'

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

test('only who is out of the team is told so; a member without the right is not', () => {
  assert.equal(
    localizedServerError('forbidden', 'You are not a member of this team'),
    'You are not a member of this team',
  )
  for (const words of [
    'Viewers cannot create projects',
    'Only the team owner can delete the team',
    'Requires one of: ADMINISTRATOR, EDITOR.',
    // The server words a role refusal in the account's language.
    'Requer uma destas funções: ADMINISTRATOR, EDITOR.',
  ])
    assert.equal(localizedServerError('forbidden', words), 'You do not have access to this.', words)
})

test('a Bot that is gone, or cannot join the project, reads in the app language', () => {
  assert.equal(
    localizedServerError('bot_not_found', 'Bot not found'),
    'This Bot is no longer available in this team.',
  )
  assert.equal(
    localizedServerError(
      'project_bot_shared',
      'A Bot others talk to joins only projects the whole team sees',
    ),
    'Bots other people talk to can only join projects the whole team sees.',
  )
})

const raw = (payload: unknown) =>
  new Error(
    `Error invoking remote method 'atlas:startGithubInstall': Error: __ATLAS_API_ERROR__${JSON.stringify(payload)}`,
  )

test('a service the server was not prepared for reads as our own sentence, with no variable name', () => {
  const line = errorLine(
    raw({
      message: 'GitHub App is not configured (set GITHUB_APP_SLUG and NUPHOS_PUBLIC_BACKEND_URL)',
      code: 'github_app_not_configured',
    }),
  )

  assert.equal(line, 'This service is not active here yet.')
  assert.doesNotMatch(line, /GITHUB_APP|NUPHOS|__ATLAS|Error invoking/)
  assert.equal(
    localizedServerError('slack_oauth_not_configured', 'Slack is not configured'),
    'This service is not active here yet.',
  )
})

test('the IPC wrapper never reaches a form, with or without a readable payload', () => {
  assert.equal(
    errorLine(raw({ message: 'Name already used', code: 'name_taken' })),
    'Name already used',
  )
  assert.equal(errorLine(new Error("Error invoking remote method 'atlas:x': Error: boom")), 'boom')
  assert.equal(
    errorLine(
      new Error("Error invoking remote method 'atlas:x': Error: __ATLAS_API_ERROR__{broken"),
    ),
    'Something went wrong',
  )
})
