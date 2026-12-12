import assert from 'node:assert/strict'
import test from 'node:test'

import { guardImageRedirects } from './image-redirect-guard.ts'

type Details = {
  url: string
  statusCode: number
  resourceType: string
  responseHeaders?: Record<string, string[]>
}
type Answer = { cancel?: boolean }

const trust = () => ({
  page: 'app://./index.html',
  serverOrigins: ['https://api.example-server.test'],
})

function install() {
  let filter: { urls: string[] } | undefined
  let listener: ((details: Details, callback: (answer: Answer) => void) => void) | undefined

  guardImageRedirects(
    {
      webRequest: {
        onHeadersReceived: (f: { urls: string[] }, l: typeof listener) => {
          filter = f
          listener = l
        },
      },
    } as never,
    trust,
  )

  return {
    filter: () => filter,
    answer(details: Details): Answer {
      let out: Answer = { cancel: true }

      listener?.(details, (answer) => {
        out = answer
      })

      return out
    },
  }
}

const redirect = (url: string, to: string, extra: Partial<Details> = {}): Details => ({
  url,
  statusCode: 302,
  resourceType: 'image',
  responseHeaders: { Location: [to] },
  ...extra,
})

test('only web requests are watched', () => {
  assert.deepEqual(install().filter()?.urls, ['https://*/*', 'http://*/*'])
})

test('an image from our server is cancelled when it is redirected off the server', () => {
  const { answer } = install()

  assert.deepEqual(
    answer(redirect('https://api.example-server.test/a.png', 'https://tracker.example.com/p.png')),
    { cancel: true },
  )
  assert.deepEqual(
    answer(
      redirect('https://api.example-server.test/a.png', 'https://api.example-server.test/b.png'),
    ),
    {},
  )
})

test('an image the person chose to load keeps its redirects', () => {
  const { answer } = install()

  assert.deepEqual(answer(redirect('https://t.example.com/a', 'https://other.example.com/b')), {})
})

test('a redirect from our server to a path of itself, or a relative one, is followed', () => {
  const { answer } = install()

  assert.deepEqual(answer(redirect('https://api.example-server.test/a.png', '/files/b.png')), {})
})

test('the header name may be written in any case', () => {
  const { answer } = install()

  assert.deepEqual(
    answer(
      redirect('https://api.example-server.test/a', '', {
        responseHeaders: { location: ['https://other.example.com/b'] },
      }),
    ),
    { cancel: true },
  )
})

test('other requests and answers that are not redirects are left alone', () => {
  const { answer } = install()
  const away = 'https://other.example.com/b'

  const own = 'https://api.example-server.test/a'

  assert.deepEqual(answer(redirect(own, away, { resourceType: 'xhr' })), {})
  assert.deepEqual(answer(redirect(own, away, { statusCode: 200 })), {})
  assert.deepEqual(answer(redirect(own, away, { responseHeaders: {} })), {})
})
