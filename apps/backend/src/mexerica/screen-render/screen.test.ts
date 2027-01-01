import { describe, expect, test } from 'bun:test'

import { MAX_MESSAGE_BYTES, prepareScreen } from './screen'

import type { Photo } from './photos'

const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2])
const size = { width: 1080, height: 1350 }
const photo = (id: string, bytes: Buffer | null = PNG): Photo => ({
  id,
  nome: `${id}.png`,
  origem: 'arquivos',
  read: () => Promise.resolve(bytes),
})
const html = (message: string) => (JSON.parse(message) as { html: string }).html

describe('a screen made ready to send', () => {
  test('swaps foto:<id> where the page loads it, and leaves the same words in text', async () => {
    const ready = await prepareScreen(
      '<img src="foto:a1"><div style="background:url(\'foto:a1\')">foto:a1</div>',
      size,
      [photo('a1')],
    )
    const data = `data:image/png;base64,${PNG.toString('base64')}`

    expect('message' in ready && html(ready.message)).toBe(
      `<img src="${data}"><div style="background:url('${data}')">foto:a1</div>`,
    )
  })

  test('answers the same for an unknown id, another type and an unreadable file', async () => {
    const photos = [
      photo('svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')),
      photo('gone', null),
    ]

    for (const id of ['nowhere', 'svg', 'gone'])
      expect(await prepareScreen(`<img src="foto:${id}">`, size, photos)).toEqual({
        error: `foto_indisponivel: ${id}`,
      })
  })

  test('refuses a screen that passes the frame once the photos are in', async () => {
    const big = Buffer.alloc(3 * 1024 * 1024)

    PNG.copy(big)
    const ready = await prepareScreen('<img src="foto:a"><img src="foto:b">', size, [
      photo('a', big),
      photo('b', big),
    ])

    expect('error' in ready && ready.error).toContain('grande demais')
    expect(MAX_MESSAGE_BYTES).toBeLessThan(8 * 1024 * 1024)
  })

  test('warns about an address that will not load', async () => {
    const ready = await prepareScreen('<img src="https://example.com/a.png">', size, [])

    expect('warnings' in ready && ready.warnings.map(({ tipo }) => tipo)).toEqual(['sem_rede'])
  })
})
