// The hidden order check in Settings, rendered for each answer of the server with made-up data.
import assert from 'node:assert/strict'

import { afterEach, describe, test } from 'bun:test'
import { Window } from 'happy-dom'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const stored = new Map([['nuphos.locale', 'en']])

Object.assign(globalThis, {
  window: Object.assign(new Window(), {
    api: new Proxy(
      { apiUrlSync: () => 'https://check.example.test' },
      { get: (api, name) => Reflect.get(api, name) ?? (() => new Promise(() => {})) },
    ),
  }),
  localStorage: {
    getItem: (name: string) => stored.get(name) ?? null,
    setItem: (name: string, value: string) => stored.set(name, value),
  },
})
const { queryClient } = await import('../../lib/query/client')
const { parseOutsideCheckOffer, parseOutsideCheckState } = await import('./contract')
const { outsideCheckKey, outsideCheckStateKey } = await import('./use-outside-check')
const { OutsideCheckSection } = await import('./OutsideCheckSection')

const USER = 'user-1'
const key = (provider: string, more: object = {}) => ({
  provider,
  last4: 'k9q2',
  status: 'ok',
  checkedAt: '',
  ...more,
})

function screen(answer: object, offer: object | null = { readsPerDay: 2000 }) {
  queryClient.setQueryData([...outsideCheckKey(USER), 'offer'], offer)
  queryClient.setQueryData(outsideCheckStateKey(USER), parseOutsideCheckState(answer))

  return renderToStaticMarkup(createElement(OutsideCheckSection, { userId: USER }))
}
const switchOf = (html: string) =>
  /aria-checked="(true|false)" aria-label="Look for hidden orders with AI"( disabled="")?/.exec(
    html,
  )

afterEach(() => queryClient.clear())

describe('the screen', () => {
  test('a server without the check shows nothing', () => {
    assert.equal(screen({ enabled: false, keys: [] }, null), '')
  })

  test('with no key it stays off, and says which keys, where to make them and where to paste', () => {
    const html = screen({ enabled: false, keys: [] })

    assert.deepEqual(switchOf(html)?.slice(1), ['false', ' disabled=""'])
    assert.match(html, /To turn it on, save a Google key below/)
    assert.match(html, /href="https:\/\/aistudio\.google\.com\/apikey"/)
    assert.match(html, /href="https:\/\/platform\.openai\.com\/api-keys"/)
    assert.equal(html.match(/placeholder="Paste a key"/g)?.length, 2)
  })

  test('with the Google key it can be turned on, and says where the text goes and the cost', () => {
    const html = screen({ enabled: false, keys: [key('google')] })

    assert.deepEqual(switchOf(html)?.slice(1), ['false', undefined])
    assert.match(html, /goes to Google and, when in doubt, to OpenAI/)
    assert.match(html, /\$0\.20 to \$0\.60 a month/)
    assert.match(html, /Without it, Google decides alone/)
    assert.match(html, /Optional/)
    assert.match(html, /The choice and the keys of the Agent&#x27;s owner count/)
  })

  test('an OpenAI key alone is not enough', () => {
    assert.equal(switchOf(screen({ enabled: false, keys: [key('openai')] }))?.[2], ' disabled=""')
  })

  test('a key with a problem is said in plain words, and it can still be turned off', () => {
    const refused = screen({ enabled: true, keys: [key('google', { status: 'invalid' })] })
    const limit = screen({ enabled: true, keys: [key('google', { problem: 'limit' })] })

    assert.match(refused, /Google refused this key/)
    assert.match(limit, /The Google account is out of credit or over its limit/)
    for (const html of [refused, limit]) {
      assert.match(html, /the AI is not checking some texts/)
      assert.deepEqual(switchOf(html)?.slice(1), ['true', undefined])
    }
  })
})

test('an offer or a state this app cannot read never passes for on or off', () => {
  assert.equal(parseOutsideCheckOffer({}), null)
  assert.equal(parseOutsideCheckOffer({ outsideCheck: { readsPerDay: 0 } }), null)
  assert.throws(() => parseOutsideCheckState({ keys: [] }))
  assert.throws(() => parseOutsideCheckState({ enabled: true }))
})
