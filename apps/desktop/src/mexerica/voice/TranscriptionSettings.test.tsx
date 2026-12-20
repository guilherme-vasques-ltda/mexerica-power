import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { queryClient } from '../../lib/query/client'

import { TranscriptionSettings } from './TranscriptionSettings'
import { voiceKey } from './use-voice'

const USER = 'user-1'
const at = (...rest: string[]) => [...voiceKey(USER), 'transcription', ...rest]
const show = () => renderToStaticMarkup(createElement(TranscriptionSettings, { userId: USER }))
const usage = { month: '2026-12', usedMinutes: 80, reservedMinutes: 0, limitMinutes: 120 }

afterEach(() => queryClient.clear())

test('an older server, or one without transcription, shows nothing', () => {
  assert.equal(show(), '')
  queryClient.setQueryData(at('capabilities'), null)
  assert.equal(show(), '')
})

test('the own key shows only its last four characters, its state and the privacy notice', () => {
  queryClient.setQueryData(at('capabilities'), {
    version: 1,
    personalKey: true,
    managed: false,
    overage: false,
  })
  queryClient.setQueryData(at('keys'), [
    { provider: 'mamute', last4: 'a1b2', status: 'invalid', checkedAt: '2026-12-01T00:00:00Z' },
  ])
  const html = show()

  assert.ok(html.includes('Audio and video transcription'), html)
  assert.ok(html.includes('Key ending in a1b2 stopped working'), html)
  assert.ok(html.includes('Mamute keeps the audio and the text for 7 days'), html)
  assert.ok(!html.includes('used this month'), html)
})

test('the managed minutes and the allowance notice, without the key where none is offered', () => {
  queryClient.setQueryData(at('capabilities'), {
    version: 1,
    personalKey: false,
    managed: true,
    overage: true,
  })
  queryClient.setQueryData(at('usage'), { ...usage, usedMinutes: 120, exceeded: true })
  const html = show()

  assert.ok(html.includes('2 h of 2 h used this month'), html)
  assert.ok(html.includes('Buy more to keep going.'), html)
  assert.ok(!html.includes('own key'), html)
  assert.ok(!html.includes('Mamute'), html)
  assert.ok(!html.includes('Translation:'), html)
})

test('the translation characters and their notice, never anything to buy', () => {
  queryClient.setQueryData(at('capabilities'), {
    version: 1,
    personalKey: false,
    managed: true,
    overage: false,
  })
  queryClient.setQueryData(at('usage'), {
    ...usage,
    exceeded: false,
    translation: {
      month: '2026-12',
      usedChars: 50000,
      reservedChars: 0,
      limitChars: 50000,
      exceeded: true,
    },
  })
  const html = show()

  assert.ok(html.includes('Translation: 50,000 of 50,000 characters'), html)
  assert.ok(html.includes('You used this month&#x27;s translation characters.'), html)
  assert.ok(!html.includes('Buy'), html)
})

test('a key saved before stays removable where the server no longer offers it', () => {
  const saved = [{ provider: 'mamute', last4: 'a1b2', status: 'ok', checkedAt: null }]

  queryClient.setQueryData(at('keys'), saved)
  let html = show()

  assert.ok(html.includes('You can still remove the key you saved.'), html)
  assert.ok(html.includes('Remove'), html)
  assert.ok(!html.includes('Paste'), html)

  queryClient.setQueryData(at('capabilities'), {
    version: 1,
    personalKey: false,
    managed: true,
    overage: false,
  })
  html = show()
  assert.ok(html.includes('You can still remove the key you saved.'), html)
})

const block = () =>
  renderToStaticMarkup(createElement(TranscriptionSettings, { userId: USER, block: true }))
const choiceOffer = {
  version: 1,
  personalKey: true,
  managed: false,
  overage: false,
  choice: { providers: ['mamute', 'deepgram'], sources: ['whatsapp', 'files', 'meetings'] },
}
const preference = (provider: string, meetings = true) => ({
  preference: { provider, sources: { whatsapp: true, files: true, meetings } },
  providers: ['mamute', 'deepgram'],
})

test('an older server shows the block as today, with no provider to pick or switches', () => {
  const { choice: _choice, ...older } = choiceOffer

  queryClient.setQueryData(at('capabilities'), older)
  const html = block()

  assert.ok(html.includes('Mamute keeps the audio and the text for 7 days'), html)
  assert.ok(!html.includes('Who transcribes'), html)
  assert.ok(!html.includes('role="switch"'), html)
})

test('the provider picker, the plain difference and one switch per source', () => {
  queryClient.setQueryData(at('capabilities'), choiceOffer)
  queryClient.setQueryData(at('preference'), preference('mamute', false))
  const html = block()

  assert.ok(html.includes('Who transcribes'), html)
  assert.ok(html.includes('Deepgram uses only your own Deepgram account'), html)
  assert.ok(html.includes('Mamute keeps the audio and the text for 7 days'), html)
  assert.equal(html.match(/role="switch"/g)?.length, 3, html)
  assert.ok(html.includes('aria-label="Meetings"'), html)
  assert.match(html, /aria-checked="false"[^>]*aria-label="Meetings"/)
  assert.ok(!/\$|USD|STT/.test(html), html)
})

test('Deepgram picked shows its own retention and asks for its key until one works', () => {
  queryClient.setQueryData(at('capabilities'), choiceOffer)
  queryClient.setQueryData(at('preference'), preference('deepgram'))
  queryClient.setQueryData(at('keys'), [])
  let html = block()

  assert.ok(html.includes('Deepgram keeps the audio only while it transcribes it'), html)
  assert.ok(html.includes('Save your Deepgram key in Connected accounts'), html)
  assert.ok(!html.includes('Mamute keeps the audio'), html)

  queryClient.setQueryData(at('keys'), [
    { provider: 'deepgram', last4: 'k9Q2', status: 'ok', checkedAt: '2026-12-18T00:00:00Z' },
  ])
  html = block()
  assert.ok(!html.includes('Save your Deepgram key'), html)
})

test('a saved provider this server no longer offers is never shown as another', () => {
  queryClient.setQueryData(at('capabilities'), choiceOffer)
  queryClient.setQueryData(at('preference'), preference('acme'))

  assert.ok(block().includes('The provider you picked is not offered on this server'))
})
