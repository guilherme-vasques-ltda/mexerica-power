// Settings > Voice and a Bot's settings with the month's cost the server sends, made-up use only.
import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const stored = new Map([['nuphos.locale', 'en']])

Object.assign(globalThis, {
  window: Object.assign(new Window(), {
    api: new Proxy(
      { apiUrlSync: () => 'https://voice.example.test' },
      { get: (api, name) => Reflect.get(api, name) ?? (() => new Promise(() => {})) },
    ),
  }),
  localStorage: {
    getItem: (name: string) => stored.get(name) ?? null,
    setItem: (name: string, value: string) => stored.set(name, value),
  },
})
const { queryClient } = await import('../../../lib/query/client')
const { voiceKey } = await import('../use-voice')
const { VoiceSettingsSection } = await import('../VoiceSettingsSection')
const { parseVoiceCost } = await import('../cost')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const { BotVoiceCostSection } = await import('../BotVoiceCostSection')

const USER = 'user-1'
const at = (...rest: string[]) => [...voiceKey(USER), ...rest]
const offer = {
  version: 1,
  call: [],
  keys: ['openai', 'google', 'xai'],
  realtime: [],
  tts: [],
  stt: ['openai', 'google', 'xai'],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
  settingsV2: true,
}
const block = (fields: object = {}) => ({
  seconds: 0,
  chars: 0,
  uses: 0,
  estimateUsd: null,
  ...fields,
})
const month = (cap: { usd: number | null; state: string }) =>
  parseVoiceCost({
    month: '2026-12',
    checkedAt: '2026-12-19',
    blocks: {
      dictation: block({ seconds: 600, uses: 4, estimateUsd: 0.045 }),
      readAloud: block({ chars: 12_000, uses: 9, estimateUsd: 7.96 }),
      live: block(),
      transcription: block(),
      audioTools: block({ uses: 3 }),
    },
    estimateUsd: 8.005,
    cap,
    prices: [
      {
        block: 'dictation',
        provider: 'openai',
        usd: 0.0045,
        unit: 'minute',
        checkedAt: '2026-12-19',
        source: 'https://developers.openai.com/api/docs/pricing',
      },
    ],
  })

function show(voice: object, cost: unknown) {
  queryClient.setQueryData(at('capabilities'), voice)
  queryClient.setQueryData(at('keys'), [])
  queryClient.setQueryData(at('cost'), cost)

  return renderToStaticMarkup(createElement(VoiceSettingsSection, { userId: USER }))
}

afterEach(() => queryClient.clear())

test('a server that offers cost shows each block, the month approximate and the cap unset', () => {
  const html = show({ ...offer, cost: 1 }, month({ usd: null, state: 'none' }))

  assert.ok(html.includes('This month on your keys: 10 min, ≈ $0.05'), html)
  assert.ok(html.includes('12,000 characters read, ≈ $7.96'), html)
  assert.ok(html.includes('Not used on your keys this month.'), html)
  assert.ok(html.includes('Use and cost this month'), html)
  assert.ok(html.includes('the invoice from your provider is the one that counts'), html)
  assert.ok(html.includes('≈ $8.01'), html)
  assert.ok(html.includes('No estimate'), 'audio tools have no published price')
  assert.ok(html.includes('No cap: cost never stops your voice.'), html)
  assert.match(html, /aria-pressed="true"[^>]*><span[^>]*>No cap</u)
  assert.ok(html.includes('only count toward the estimate: they are not stopped'), html)
  assert.ok(html.includes('The cap is a help, not a guarantee'), 'the cap is not a promise')
  assert.ok(html.includes('Calculator'), html)
})

test('the cap warns from 80% and says when it was reached', () => {
  assert.ok(
    show({ ...offer, cost: 1 }, month({ usd: 10, state: 'near' })).includes(
      'Close to the cap: ≈ $8.01 of $10.00.',
    ),
  )
  const reached = show({ ...offer, cost: 1 }, month({ usd: 5, state: 'reached' }))

  assert.ok(reached.includes('Cap reached'), reached)
  assert.match(reached, /aria-pressed="true"[^>]*><span[^>]*>\$5\.00</u)
})

test('a server before it shows no cost at all', () => {
  const html = show(offer, month({ usd: null, state: 'none' }))

  for (const words of ['This month on your keys', 'Use and cost this month', 'Monthly cap'])
    assert.ok(!html.includes(words), words)
})

function showBot(voice: object, owned: boolean) {
  queryClient.setQueryData(at('capabilities'), voice)
  queryClient.setQueryData(at('cost', 'bot', 'bot-1'), month({ usd: null, state: 'none' }))

  return renderToStaticMarkup(
    createElement(
      CurrentUserContext.Provider,
      { value: { id: USER } as never },
      createElement(BotVoiceCostSection, { bot: 'bot-1', owned }),
    ),
  )
}

test("a Bot's use shows to its maker only, approximate, and not on a server before it", () => {
  const html = showBot({ ...offer, cost: 1 }, true)

  assert.ok(html.includes('Voice use this month'), html)
  assert.ok(html.includes('12,000 characters read'), html)
  assert.ok(html.includes('≈ $8.01'), html)
  assert.ok(!html.includes('Live conversation'), 'an unused block is left out')
  assert.equal(showBot({ ...offer, cost: 1 }, false), '')
  assert.equal(showBot(offer, true), '')
})
