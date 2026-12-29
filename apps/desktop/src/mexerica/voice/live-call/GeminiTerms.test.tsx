import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { queryClient } from '../../../lib/query/client'

import { geminiTermsKey } from './gemini-terms'
import { GeminiTermsCard } from './GeminiTerms'

const USER = 'user-1'
const show = () => renderToStaticMarkup(createElement(GeminiTermsCard, { userId: USER }))
const PLAIN =
  'On the free tier, Google may use what you say to improve its products, including with human review. On the paid tier, it does not.'

afterEach(() => queryClient.clear())

test('terms not accepted yet: the plain words and the button to accept them', () => {
  queryClient.setQueryData(geminiTermsKey(USER), { version: 1, accepted: false })
  const html = show()

  assert.ok(html.includes(PLAIN), html)
  assert.ok(html.includes('>Accept<'), html)
  assert.ok(!html.includes('You accepted these terms.'), html)
})

test('terms accepted: the words stay, the button goes', () => {
  queryClient.setQueryData(geminiTermsKey(USER), { version: 1, accepted: true })
  const html = show()

  assert.ok(html.includes(PLAIN), html)
  assert.ok(html.includes('You accepted these terms.'), html)
  assert.ok(!html.includes('>Accept<'), html)
})

test('before the server answers, nothing can be accepted', () => {
  const html = show()

  assert.ok(html.includes(PLAIN), html)
  assert.ok(!html.includes('>Accept<'), html)
})

test('terms newer than this app: no button to accept them, the app asks for an update', () => {
  queryClient.setQueryData(geminiTermsKey(USER), { version: 2, accepted: false })
  const html = show()

  assert.ok(html.includes('Update the app to call your Agent.'), html)
  assert.ok(!html.includes('>Accept<'), html)
})
