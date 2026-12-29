import assert from 'node:assert/strict'

import { afterEach, beforeEach, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { queryClient } from '../../../lib/query/client'
import { savedLiveCallPicks, saveLiveCallPicks } from '../realtime-contract'

import { keepPace } from './keep-pace'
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
      pick: () => undefined,
    }),
  )

test('the screen says the voice is for the next call, and whose voice it changes', () => {
  const own = choices('cedar', true)

  assert.ok(own.includes('Cedar'), own)
  assert.ok(own.includes('From the next call with this Agent.'), own)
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

/** A server that takes a save only over the version it has now, and answers late. */
function versioned() {
  let live: object = { enabled: true, choice: { ...CHOICE, pace: 'normal' } }
  let version = 1
  const late = () => new Promise((resolve) => setTimeout(resolve, 5))
  const view = () => ({ value: live, revision: `r${version}`, inherited: false })

  Object.assign(globalThis, {
    window: {
      ...(globalThis as { window?: object }).window,
      api: {
        mexericaBotVoiceArea: async () => {
          const now = view()

          await late()

          return now
        },
        mexericaSaveBotVoiceArea: async (
          _team: string,
          _bot: string,
          _area: string,
          change: { value: object; ifRevision: string },
        ) => {
          await late()
          if (change.ifRevision !== `r${version}`) throw new Error('conflict')
          const old = live

          live = change.value
          version++

          return { view: view(), before: old }
        },
      },
    },
  })

  return () => live
}

test('a pace and a voice picked in a row are both kept, in either order', async () => {
  const pace = () => keepPace('u', 't', 'b', 'fast')
  const voice = () => keepBotVoice('u', 't', 'b', 'openai', 'sage')

  for (const picks of [
    [pace, voice],
    [voice, pace],
  ]) {
    queryClient.clear()
    const live = versioned()

    await Promise.all(picks.map((pick) => pick()))
    assert.deepEqual(live(), { enabled: true, choice: { ...CHOICE, voice: 'sage', pace: 'fast' } })
  }
})

test('a save that failed does not hold the next one', async () => {
  saved({ enabled: true, choice: CHOICE })
  const refused = keepPace('u', 't', 'b', 'fast')

  await assert.rejects(refused, /conflict/u)
  queryClient.clear()
  const live = versioned()

  await keepBotVoice('u', 't', 'b', 'openai', 'sage')
  assert.deepEqual(live(), { enabled: true, choice: { ...CHOICE, voice: 'sage', pace: 'normal' } })
})
