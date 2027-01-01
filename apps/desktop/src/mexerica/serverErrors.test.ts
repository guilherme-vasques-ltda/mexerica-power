import assert from 'node:assert/strict'
import { test } from 'node:test'

import { textInLocale } from '../i18n/index.ts'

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
    'This Agent is no longer available in this team.',
  )
  assert.equal(
    localizedServerError(
      'project_bot_shared',
      'A Bot others talk to joins only projects the whole team sees',
    ),
    'Agents other people talk to can only join projects the whole team sees.',
  )
})

const raw = (payload: unknown) =>
  new Error(
    `Error invoking remote method 'atlas:startGithubInstall': Error: __ATLAS_API_ERROR__${JSON.stringify(payload)}`,
  )

test('Grok routine save errors distinguish the address, the key and the server setup', async () => {
  const errors = [
    [
      'bridge_bell_invalid_url',
      'Copy the webhook address from the Grok routine.',
      'Copie o endereço do webhook da rotina do Grok.',
    ],
    [
      'bridge_bell_invalid_key',
      'Copy the webhook key from the Grok routine.',
      'Copie a chave do webhook da rotina do Grok.',
    ],
    [
      'bridge_bell_encryption_unavailable',
      'The server is not set up to store the routine key.',
      'O servidor não está configurado para guardar a chave da rotina.',
    ],
  ]

  for (const [code, english, portuguese] of errors) {
    const line = errorLine(raw({ code, message: 'Operação indisponível.' }))

    assert.equal(line, english)
    assert.equal(await textInLocale(line, 'pt-BR'), portuguese)
  }
})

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

test('a Linear failure reads in the app language, and a reason Linear gives stays as it came', () => {
  for (const [code, message, shown] of [
    ['linear_failed', 'Linear did not answer', 'Try again in a moment.'],
    [
      'linear_rate_limited',
      'Linear asked to slow down; try later',
      'Linear is busy right now. Try again in a moment.',
    ],
    [
      'linear_not_found',
      'Linear issue not found',
      'This Linear account can no longer see this issue.',
    ],
    ['linear_not_found', 'Linear account not found', 'Linear account not found'],
    ['linear_refused', 'Not allowed by the team.', 'Not allowed by the team.'],
  ] as const)
    assert.equal(localizedServerError(code, message), shown)
})
