import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chatTurn } from './chat-turn.ts'

import type { Runtime } from './chat-turn.ts'

const runtime = {
  model: 'local',
  managed: false,
  identity: { server: 'https://server.invalid' },
  revision: 1,
  check: () => {},
  checkChatModel: () => undefined,
  discard: () => {},
  readModels: () => ({ available: ['local'], visible: ['local'] }),
} as unknown as Runtime

function systemPrompt(value: unknown) {
  const meta = {
    'dev.openab/credentials': { NUPHOS_TOKEN: 'token' },
    'ai.nuphos/session': {
      env: { NUPHOS_TEAM_ID: 'team', NUPHOS_SESSION_ID: 'bot' },
      systemPrompt: value,
    },
  }
  const { request, cancel } = chatTurn(
    runtime,
    'instance',
    { id: 'session', scope: JSON.stringify(['team', 'bot']) },
    { prompt: [{ type: 'text', text: 'oi' }], _meta: { 'dev.openab/sessionMeta': meta } },
  )

  cancel()

  return request.systemPrompt
}

test('everything the server sends after the chat marker follows the chat rules intact', () => {
  const rules = systemPrompt(undefined)
  const sent = [
    'You are the Mexerica Agent.\n\n# How to answer\n\n- Lead with the answer.',
    '<nuphos_instructions>\nUse short replies.\n</nuphos_instructions>',
    '<nuphos_bot_role>\n- A brief is all a Task knows.\n</nuphos_bot_role>',
  ].join('\n\n')

  assert.equal(systemPrompt(`[Mexerica chat v1]\n${sent}`), `${rules}\n\n${sent}`)
  assert.equal(systemPrompt('[Mexerica chat v1]\n'), `${rules}\n\n`)
})

test('a prompt without the chat marker leaves only the chat rules', () => {
  const rules = systemPrompt(undefined)

  assert.ok(rules.startsWith('You are a Mexerica bot.'))
  assert.equal(systemPrompt('You are the Mexerica Agent.'), rules)
  assert.equal(systemPrompt(' [Mexerica chat v1]\nUse short replies.'), rules)
})
