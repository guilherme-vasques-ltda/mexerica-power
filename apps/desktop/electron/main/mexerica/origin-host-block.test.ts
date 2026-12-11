import assert from 'node:assert/strict'
import test from 'node:test'

import { ORIGIN_HOST_PATTERNS, blockOriginHost } from './origin-host-block.ts'

test('requests to the origin servers are cancelled, redirects included', () => {
  let filter: { urls: string[] } | undefined
  let listener:
    ((details: unknown, callback: (response: { cancel?: boolean }) => void) => void) | undefined

  blockOriginHost({
    webRequest: {
      onBeforeRequest: (f: { urls: string[] }, l: typeof listener) => {
        filter = f
        listener = l
      },
    },
  } as never)

  assert.deepEqual(filter?.urls, ORIGIN_HOST_PATTERNS)
  assert.deepEqual(ORIGIN_HOST_PATTERNS, [
    '*://nuphos.ai/*',
    '*://*.nuphos.ai/*',
    '*://mexerica.app/_reply-images/*',
    '*://*.mexerica.app/_reply-images/*',
  ])
  let answer: { cancel?: boolean } | undefined

  listener?.({ url: 'https://mexerica.app/_reply-images/x', redirectURL: undefined }, (r) => {
    answer = r
  })
  assert.deepEqual(answer, { cancel: true })
})
