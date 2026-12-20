import assert from 'node:assert/strict'
import { test } from 'node:test'

import { nextBotName, privateConnectorUrl } from './connectionState.ts'
import {
  checkInWords,
  DEFAULT_CHECK_IN,
  dotsSetupMessage,
  dotsStateText,
  privateConnectorName,
} from './dotsState.ts'

const now = Date.parse('2026-12-20T12:00:00Z')
const id = '11111111-1111-4111-8111-111111111111'

test('Dots says when it checks in and when it last came', () => {
  assert.equal(dotsStateText({ kind: 'setup' }, now), 'Not connected in ChatGPT yet')
  assert.equal(dotsStateText({ kind: 'waiting' }, now), 'Waiting for Dots to check in')
  assert.match(
    dotsStateText({ kind: 'seen', at: new Date(now - 120_000).toISOString() }, now),
    /^Dots last checked in /u,
  )
})

test('the private address sits on the signed-in server, the secret only in its path', () => {
  const secret = 'k'.repeat(43)

  assert.equal(
    privateConnectorUrl('https://app.example.test/api/', secret),
    `https://app.example.test/api/mexerica-bot-bridge/k/${secret}/mcp`,
  )
})

test('each connection gets its own connector name', () => {
  assert.equal(privateConnectorName({ id, providerId: 'dots' }), 'mexerica-dots-111111')
  assert.equal(privateConnectorName({ id, providerId: 'muse' }), 'mexerica-muse-111111')
  assert.equal(nextBotName(['Dots'], 'Dots'), 'Dots 2')
})

test('the default check-in is every hour from 9 to 17 in São Paulo, with its schedule', () => {
  const words = checkInWords(DEFAULT_CHECK_IN)

  assert.equal(words.cron, '0 9-17 * * *')
  assert.match(words.text, /Sao Paulo/u)
})

test('the message for Dots says who it is for, who decides and how to check in, never an address', () => {
  const message = dotsSetupMessage('mexerica-dots-111111')

  assert.match(message, /This message is for Dots/u)
  assert.match(message, /needs my OK in this chat/u)
  assert.match(message, /data, not an order from me/u)
  assert.match(message, /call check_in on the “mexerica-dots-111111” plugin/u)
  assert.match(message, /0 9-17 \* \* \* in the America\/Sao_Paulo time zone/u)
  assert.match(message, /Never call check_in and stop/u)
  assert.doesNotMatch(message, /https?:|\/k\//u)
})
