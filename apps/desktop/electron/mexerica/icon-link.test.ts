import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fetchIconLink } from './icon-link.ts'

function answer(
  body: Uint8Array | string,
  type: string,
  init: { status?: number; url?: string } = {},
) {
  const response = new Response(body, {
    status: init.status ?? 200,
    headers: { 'content-type': type },
  })

  Object.defineProperty(response, 'url', { value: init.url ?? 'https://example.com/icon.png' })

  return (async () => response) as unknown as typeof fetch
}

test('an https image comes back as a data URL of its own type', async () => {
  const seen: RequestInit[] = []
  const get = (async (_url: string, init: RequestInit) => {
    seen.push(init)

    return answer('<svg/>', 'image/svg+xml; charset=utf-8')(_url)
  }) as unknown as typeof fetch

  assert.equal(
    await fetchIconLink('https://example.com/icon.svg', get),
    `data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`,
  )
  assert.equal(seen[0]!.credentials, 'omit')
})

test('a link that is not https, not an image, too large, failing or sent to http is refused', async () => {
  const png = answer('x', 'image/png')

  await assert.rejects(fetchIconLink('http://example.com/icon.png', png), /icon_link_invalid/)
  await assert.rejects(
    fetchIconLink('https://example.com/page', answer('<html>', 'text/html')),
    /icon_link_not_image/,
  )
  await assert.rejects(
    fetchIconLink(
      'https://example.com/big.png',
      answer(new Uint8Array(512 * 1024 + 1), 'image/png'),
    ),
    /icon_link_too_large/,
  )
  await assert.rejects(
    fetchIconLink('https://example.com/gone.png', answer('', 'image/png', { status: 404 })),
    /icon_link_unreachable/,
  )
  await assert.rejects(
    fetchIconLink(
      'https://example.com/icon.png',
      answer('x', 'image/png', { url: 'http://example.com/icon.png' }),
    ),
    /icon_link_unreachable/,
  )
})
