import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { queryClient } from '../../../lib/query/client'

import { callWithGeminiBot, closeGeminiBotAsk, geminiBotKey } from './gemini-bot'
import { GeminiBotCard } from './GeminiBot'

const USER = 'user-1'
const show = () => renderToStaticMarkup(createElement(GeminiBotCard, { userId: USER }))
const PLAIN = 'its answers are sent to Google to be spoken'
const FREE = 'including with human review'

type Choice = { version: number; decided: boolean; allowed: boolean }

afterEach(() => {
  queryClient.clear()
  closeGeminiBotAsk()
})

/** One Gemini call placed with the server answering `choice`, or failing to answer. */
async function placed(choice: Choice | Error) {
  let calls = 0

  Object.assign(globalThis, {
    window: {
      ...(globalThis as { window?: object }).window,
      api: {
        mexericaGeminiBot: () =>
          choice instanceof Error ? Promise.reject(choice) : Promise.resolve(choice),
      },
    },
  })
  await callWithGeminiBot('conv-1', () => {
    calls++
  })

  return calls
}

test('a person who already chose, either way, is called at once', async () => {
  assert.equal(await placed({ version: 1, decided: true, allowed: true }), 1)
  assert.equal(await placed({ version: 1, decided: true, allowed: false }), 1)
})

test('a person who never chose is asked first: the call waits', async () => {
  assert.equal(await placed({ version: 1, decided: false, allowed: false }), 0)
})

test('a server without the choice, or a choice this app cannot show, never holds the call back', async () => {
  assert.equal(await placed(new Error('not found')), 1)
  assert.equal(await placed({ version: 2, decided: false, allowed: false }), 1)
})

test('not allowed: the plain words, what Google may do on the free tier, and the button to allow', () => {
  queryClient.setQueryData(geminiBotKey(USER), { version: 1, decided: false, allowed: false })
  const html = show()

  assert.ok(html.includes(PLAIN), html)
  assert.ok(html.includes(FREE), html)
  assert.ok(html.includes('conversation, files, tool results and other people&#x27;s data'), html)
  assert.ok(html.includes('Anything the microphone picks up, including other voices nearby'), html)
  assert.ok(html.includes('Not allowed: Gemini calls only talk.'), html)
  assert.ok(html.includes('>Allow<'), html)
  assert.ok(!html.includes('Stop allowing'), html)
})

test('allowed: the words stay, and the button takes it back', () => {
  queryClient.setQueryData(geminiBotKey(USER), { version: 1, decided: true, allowed: true })
  const html = show()

  assert.ok(html.includes(PLAIN), html)
  assert.ok(html.includes('You allowed this.'), html)
  assert.ok(html.includes('>Stop allowing<'), html)
})

test('a server without the choice, or one this app cannot show: nothing is offered', () => {
  assert.equal(show(), '')
  queryClient.setQueryData(geminiBotKey(USER), { version: 2, decided: false, allowed: false })
  assert.equal(show(), '')
})
