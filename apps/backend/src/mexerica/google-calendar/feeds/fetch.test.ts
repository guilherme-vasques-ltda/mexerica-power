import { describe, expect, test } from 'bun:test'

import { FEED_MAX_BYTES, feedUrl, fetchFeed, urlHint } from './fetch'

import type { FeedFetchDeps } from './fetch'
import type { PinnedRequestInput } from '@/lib/net/safe-outbound'

const ICS = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n'

/** A simulated internet: names to addresses, and one answer per URL. */
function net(
  hosts: Record<string, string[]>,
  pages: Record<string, () => Response>,
): FeedFetchDeps & { dialled: PinnedRequestInput[] } {
  const dialled: PinnedRequestInput[] = []

  return {
    dialled,
    lookup: async (host) => {
      const addresses = hosts[host]

      if (!addresses) throw new Error('ENOTFOUND')

      return addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))
    },
    request: async (input) => {
      dialled.push(input)
      const page = pages[input.url.toString()]

      return page ? page() : new Response('no', { status: 404 })
    },
  }
}

const PUBLIC = { 'calendar.example.com': ['93.184.215.14'], 'cdn.example.net': ['93.184.215.15'] }

describe('a calendar link is read only from the public internet, over https', () => {
  test('webcal:// is read as https://, and the connection goes to the checked address', async () => {
    const world = net(PUBLIC, {
      'https://calendar.example.com/private-token/basic.ics': () => new Response(ICS),
    })

    expect(await fetchFeed('webcal://calendar.example.com/private-token/basic.ics', world)).toBe(
      ICS,
    )
    expect(world.dialled[0]?.target.address).toBe('93.184.215.14')
  })

  for (const raw of [
    'http://calendar.example.com/a.ics',
    'ftp://calendar.example.com/a.ics',
    'https://user:pass@calendar.example.com/a.ics',
    'https://calendar.example.com:8443/a.ics',
    'not a link',
  ]) {
    test(`refused as invalid: ${raw}`, () => {
      expect(() => feedUrl(raw)).toThrow(expect.objectContaining({ code: 'feed_url_invalid' }))
    })
  }

  for (const raw of [
    'https://localhost/a.ics',
    'https://127.0.0.1/a.ics',
    'https://10.0.0.5/a.ics',
    'https://169.254.169.254/latest',
    'https://[::1]/a.ics',
    'https://printer.local/a.ics',
    'https://intranet/a.ics',
  ]) {
    test(`refused as private: ${raw}`, () => {
      expect(() => feedUrl(raw)).toThrow(expect.objectContaining({ code: 'feed_private_address' }))
    })
  }

  test('a name that resolves to a private address is never dialled', async () => {
    const world = net({ 'calendar.example.com': ['93.184.215.14', '192.168.0.10'] }, {})

    await expect(fetchFeed('https://calendar.example.com/a.ics', world)).rejects.toMatchObject({
      code: 'feed_private_address',
    })
    expect(world.dialled).toHaveLength(0)
  })

  test('each redirect is checked before it is followed', async () => {
    const toPrivate = net(
      { ...PUBLIC, 'evil.example.org': ['10.1.2.3'] },
      {
        'https://calendar.example.com/a.ics': () =>
          new Response(null, { status: 302, headers: { location: 'https://evil.example.org/x' } }),
      },
    )
    const toHttp = net(PUBLIC, {
      'https://calendar.example.com/a.ics': () =>
        new Response(null, { status: 301, headers: { location: 'http://cdn.example.net/a.ics' } }),
    })
    const fine = net(PUBLIC, {
      'https://calendar.example.com/a.ics': () =>
        new Response(null, { status: 302, headers: { location: '/b.ics' } }),
      'https://calendar.example.com/b.ics': () =>
        new Response(null, { status: 302, headers: { location: 'https://cdn.example.net/c.ics' } }),
      'https://cdn.example.net/c.ics': () => new Response(ICS),
    })

    await expect(fetchFeed('https://calendar.example.com/a.ics', toPrivate)).rejects.toMatchObject({
      code: 'feed_private_address',
    })
    expect(toPrivate.dialled).toHaveLength(1)
    await expect(fetchFeed('https://calendar.example.com/a.ics', toHttp)).rejects.toMatchObject({
      code: 'feed_url_invalid',
    })
    expect(await fetchFeed('https://calendar.example.com/a.ics', fine)).toBe(ICS)
    expect(fine.dialled.map((input) => input.target.address)).toEqual([
      '93.184.215.14',
      '93.184.215.14',
      '93.184.215.15',
    ])
  })

  test('more than three redirects is refused', async () => {
    const loop = net(PUBLIC, {
      'https://calendar.example.com/a.ics': () =>
        new Response(null, { status: 302, headers: { location: '/a.ics' } }),
    })

    await expect(fetchFeed('https://calendar.example.com/a.ics', loop)).rejects.toMatchObject({
      code: 'feed_unreachable',
    })
    expect(loop.dialled).toHaveLength(4)
  })

  test('over 2 MB, or not a calendar, is refused', async () => {
    const big = net(PUBLIC, {
      'https://calendar.example.com/a.ics': () =>
        new Response(`${ICS}${'x'.repeat(FEED_MAX_BYTES)}`),
    })
    const declared = net(PUBLIC, {
      'https://calendar.example.com/a.ics': () =>
        new Response('x', { headers: { 'content-length': String(FEED_MAX_BYTES + 1) } }),
    })
    const login = net(PUBLIC, {
      'https://calendar.example.com/a.ics': () => new Response('<html>Sign in</html>'),
    })

    await expect(fetchFeed('https://calendar.example.com/a.ics', big)).rejects.toMatchObject({
      code: 'feed_too_large',
    })
    await expect(fetchFeed('https://calendar.example.com/a.ics', declared)).rejects.toMatchObject({
      code: 'feed_too_large',
    })
    await expect(fetchFeed('https://calendar.example.com/a.ics', login)).rejects.toMatchObject({
      code: 'feed_not_calendar',
    })
  })

  test('what the app shows of a link never includes its path or token', () => {
    const hint = urlHint(
      feedUrl('webcal://calendar.example.com/private-abc123/basic.ics'),
      'f00dcafe',
    )

    expect(hint).toBe('calendar.example.com/…f00d')
    expect(hint).not.toContain('private')
  })
})
