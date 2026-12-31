import { describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { resolvePublicTarget } from '@/lib/net/safe-outbound'

import { openDownload } from './personal-capy-download'

import type { pinnedFetch } from '@/lib/net/safe-outbound'

const answering = (response: () => Response) => {
  const asked: unknown[] = []
  const fetch = ((url: string, init?: object) => {
    asked.push([url, init])

    return Promise.resolve(response())
  }) as typeof pinnedFetch

  return { asked, fetch }
}

describe('the download of a Captain’s file', () => {
  test('never asks a public host over plain http', async () => {
    const host = answering(() => new Response('all of it'))

    await expect(openDownload('http://example.com/file', host.fetch)).rejects.toThrow()
    expect(host.asked).toEqual([])
  })

  test('refuses anything but 200, even with the whole body', async () => {
    for (const status of [203, 206, 403, 500]) {
      const host = answering(() => new Response('all of it', { status }))

      await expect(openDownload('https://example.com/file', host.fetch)).rejects.toThrow()
    }
  })

  test('asks for a public address only, with no credential', async () => {
    const host = answering(() => new Response('all of it'))
    const download = await openDownload('https://example.com/file', host.fetch)

    download.close()
    expect(host.asked).toEqual([
      ['https://example.com/file', { signal: expect.any(AbortSignal), publicOnly: true }],
    ])
  })

  test('public only refuses a private name whatever the operator allows', async () => {
    const { outbound } = config.byos
    const allowed = outbound.allowPrivateHosts
    const lookup = () => Promise.resolve([{ address: '10.0.0.1', family: 4 }])

    outbound.allowPrivateHosts = true
    try {
      await expect(
        resolvePublicTarget('https://files.example.com/', lookup, true),
      ).rejects.toThrow()
      expect((await resolvePublicTarget('https://files.example.com/', lookup)).address).toBe(
        '10.0.0.1',
      )
    } finally {
      outbound.allowPrivateHosts = allowed
    }
  })
})
