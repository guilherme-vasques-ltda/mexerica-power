import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { queryClient } from '../../../lib/query/client'

import { keepPace, keepsPace } from './keep-pace'
import { PaceChoices, PaceControl } from './PaceControl'

import type { CallPace, CallState } from './state'

const choices = (pace: CallPace, kept = true) =>
  renderToStaticMarkup(createElement(PaceChoices, { pace, kept, pick: () => undefined }))
const control = (state: Partial<CallState>) =>
  renderToStaticMarkup(
    createElement(PaceControl, {
      state: { sessionId: 's1', provider: 'openai', phase: 'live', muted: false, ...state },
    }),
  )
const pressed = (html: string) =>
  [...html.matchAll(/aria-pressed="true"[^>]*>([^<]+)</gu)].map((match) => match[1])

afterEach(() => {
  queryClient.clear()
})

test('the pace marked is the confirmed one, not the one just asked for', () => {
  const html = choices({ current: 'normal', asked: 'slow' })

  assert.deepEqual(pressed(html), ['Normal'])
  assert.ok(html.includes('Changing the pace…'), html)
  assert.deepEqual(pressed(choices({ current: 'slow' })), ['Slow'])
})

test('a refused pace is told in plain words', () => {
  const html = choices({ current: 'normal', refused: true })

  assert.deepEqual(pressed(html), ['Normal'])
  assert.ok(html.includes('The pace did not change. The call goes on.'), html)
})

test('the screen says whether the pace stays for the next calls', () => {
  assert.ok(choices({ current: 'normal' }).includes('next calls'))
  assert.ok(choices({ current: 'normal' }, false).includes('Only for this call.'))
})

test('the button shows once the call is live, whether or not its pace can change', () => {
  assert.ok(control({ pace: { current: 'normal' } }).includes('Voice and pace'))
  assert.ok(control({ provider: 'google' }).includes('Voice and pace'))
  assert.ok(control({}).includes('Voice and pace'))
  assert.equal(control({ phase: 'connecting', pace: { current: 'normal' } }), '')
})

/** The Bot's saved live voice as the server has it, and what this app writes to it. */
function saved(live: unknown) {
  const writes: unknown[] = []

  Object.assign(globalThis, {
    window: {
      ...(globalThis as { window?: object }).window,
      api: {
        mexericaBotVoiceArea: () =>
          Promise.resolve({ value: live, revision: 'r7', inherited: false }),
        mexericaSaveBotVoiceArea: (...args: unknown[]) => {
          writes.push(args)

          return Promise.reject(new Error('conflict'))
        },
      },
    },
  })

  return writes
}

test('only the pace of the saved choice changes, over the version just read', async () => {
  const choice = { provider: 'openai', model: 'gpt-live-1.2', voice: 'marin', tone: 'calm' }
  const writes = saved({ enabled: true, choice })

  await assert.rejects(keepPace('u', 't', 'b', 'slow'), /conflict/u)
  assert.deepEqual(writes, [
    [
      't',
      'b',
      'live',
      { value: { enabled: true, choice: { ...choice, pace: 'slow' } }, ifRevision: 'r7' },
    ],
  ])
})

test('a Bot with no OpenAI voice of its own gets nothing saved', async () => {
  const writes = saved({ enabled: true, choice: null })

  await keepPace('u', 't', 'b', 'slow')
  assert.deepEqual(writes, [])
  assert.equal(keepsPace(undefined), false)
})
