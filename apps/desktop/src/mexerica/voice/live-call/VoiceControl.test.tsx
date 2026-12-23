import assert from 'node:assert/strict'

import { afterEach, beforeEach, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { queryClient } from '../../../lib/query/client'
import { savedLiveCallPicks, saveLiveCallPicks } from '../realtime-contract'

import { keepBotVoice, keepUsualVoice, nextVoice } from './keep-voice'
import { VoiceChoices } from './VoiceControl'

import type { Live } from '../../../../shared/mexerica/voice/bot-voice-areas'
import type { RealtimeOptions } from '../realtime-contract'

const OPTIONS: RealtimeOptions = {
  provider: 'openai',
  models: ['gpt-live-1.2', 'gpt-live-1'],
  defaultModel: 'gpt-live-1.2',
  voices: ['marin', 'cedar', 'sage'],
  defaultVoice: 'marin',
}
const CHOICE = { provider: 'openai', model: 'gpt-live-1.2', voice: 'marin', tone: 'calm' } as const
const before = globalThis.localStorage

beforeEach(() => {
  const kept = new Map<string, string>()

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
    },
  })
})
afterEach(() => {
  queryClient.clear()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: before })
})

const choices = (voice: string, own: boolean) =>
  renderToStaticMarkup(
    createElement(VoiceChoices, {
      voices: OPTIONS.voices,
      voice,
      own,
      saving: false,
      pick: () => undefined,
    }),
  )

test('the screen says the voice is for the next call, and whose voice it changes', () => {
  const own = choices('cedar', true)

  assert.ok(own.includes('Cedar'), own)
  assert.ok(own.includes('From the next call with this Bot.'), own)
  assert.ok(choices('cedar', false).includes('This is your usual voice'))
})

test("the next call has the Bot's own voice, or the usual one of the same provider", () => {
  const own: Live = { enabled: true, choice: { ...CHOICE, voice: 'sage' } }

  assert.equal(nextVoice('u', OPTIONS, own), 'sage')
  assert.equal(nextVoice('u', OPTIONS, { enabled: true, choice: null }), 'marin')
  saveLiveCallPicks('u', { provider: 'openai', voice: 'cedar' })
  assert.equal(nextVoice('u', OPTIONS, { enabled: true, choice: null }), 'cedar')
  saveLiveCallPicks('u', { provider: 'google', voice: 'Puck' })
  assert.equal(nextVoice('u', OPTIONS, undefined), 'marin')
})

test('another usual voice leaves the model and the silence as they were', () => {
  saveLiveCallPicks('u', {
    provider: 'openai',
    model: 'gpt-live-1',
    voice: 'marin',
    silenceSeconds: 120,
  })
  keepUsualVoice('u', OPTIONS, 'sage')
  assert.deepEqual(savedLiveCallPicks('u'), {
    provider: 'openai',
    model: 'gpt-live-1',
    voice: 'sage',
    silenceSeconds: 120,
  })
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

test("only the voice of the Bot's choice changes, over the version just read", async () => {
  const writes = saved({ enabled: true, choice: CHOICE })

  await assert.rejects(keepBotVoice('u', 't', 'b', 'openai', 'sage'), /conflict/u)
  assert.deepEqual(writes, [
    [
      't',
      'b',
      'live',
      { value: { enabled: true, choice: { ...CHOICE, voice: 'sage' } }, ifRevision: 'r7' },
    ],
  ])
})

test('a choice that went elsewhere meanwhile is never overwritten', async () => {
  for (const choice of [null, { ...CHOICE, provider: 'google' }]) {
    queryClient.clear()
    const writes = saved({ enabled: true, choice })

    await assert.rejects(keepBotVoice('u', 't', 'b', 'openai', 'sage'), /elsewhere/u)
    assert.deepEqual(writes, [])
  }
})
