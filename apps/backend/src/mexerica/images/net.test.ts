import { expect, test } from 'bun:test'

import { OutboundBlockedError } from '@/lib/net/safe-outbound'

import { falDownload, falSubmit } from './fal'
import { falFetch } from './net'
import { FILE_URL, KEY, PROMPT } from './test-doubles'

import type { pinnedFetch } from '@/lib/net/safe-outbound'

const reply = (response: Response | Error) => {
  const asked: string[] = []
  const fetchFn: typeof pinnedFetch = (url) => {
    asked.push(url)

    return response instanceof Error ? Promise.reject(response) : Promise.resolve(response)
  }

  return { asked, fetchFn }
}
const submit = falSubmit(KEY, { prompt: PROMPT, width: 1024, height: 1024 })

test('a redirect is refused and never followed, with the key or without', async () => {
  for (const request of [submit, falDownload(FILE_URL, null)]) {
    const { asked, fetchFn } = reply(
      new Response(null, { status: 302, headers: { location: 'https://evil.example/' } }),
    )

    expect(await falFetch(request, fetchFn)).toEqual({ ok: false, sent: true, why: 'redirect' })
    expect(asked).toEqual([request.url])
  }
})

test("only fal.ai's own hosts are ever reached", async () => {
  for (const url of [
    'https://evil.example/a.jpg',
    'http://v3b.fal.media/a.jpg',
    'https://169.254.169.254/latest',
    'https://queue.fal.run.evil.example/',
  ]) {
    const { asked, fetchFn } = reply(new Response('x'))

    expect(await falFetch({ ...submit, url }, fetchFn)).toMatchObject({ ok: false, sent: false })
    expect(asked).toEqual([])
  }
})

test('a body over the limit is dropped, said or not in its headers', async () => {
  const request = { ...falDownload(FILE_URL, null), maxBytes: 4 }

  for (const response of [
    new Response(new Uint8Array(5)),
    new Response('x', { headers: { 'content-length': '5' } }),
  ])
    expect(await falFetch(request, reply(response).fetchFn)).toMatchObject({ why: 'too_large' })
  expect(await falFetch(request, reply(new Response(new Uint8Array(4))).fetchFn)).toMatchObject({
    ok: true,
    status: 200,
  })
})

test('only a request stopped before leaving is known not to be sent', async () => {
  const blocked = reply(new OutboundBlockedError('blocked', 400))
  const cut = reply(new Error(`socket closed at ${FILE_URL}`))

  expect(await falFetch(submit, blocked.fetchFn)).toMatchObject({ sent: false })
  const answer = await falFetch(submit, cut.fetchFn)

  expect(answer).toEqual({ ok: false, sent: true, why: 'network' })
})
