// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { read } from './jev-request'

const LIMIT = 32 * 1024
const request = (
  body: string | Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array> | null,
  headers?: Record<string, string>,
) => new Request('https://example.com', { method: 'POST', body, headers })
const streamed = (...pieces: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces) controller.enqueue(new TextEncoder().encode(piece))
      controller.close()
    },
  })

test('a body up to 32 KiB is parsed, and one byte more is refused while it streams', async () => {
  const fits = JSON.stringify('a'.repeat(LIMIT - 2))

  expect(await read(request(streamed(fits.slice(0, 9), fits.slice(9))))).toHaveLength(LIMIT - 2)
  await expect(read(request(streamed(fits, ' ')))).rejects.toThrow(RangeError)
  await expect(read(request(JSON.stringify('😀'.repeat(9000))))).rejects.toThrow(RangeError)
})

test('a declared size over the limit is refused, also under a smaller limit', async () => {
  const declared = (size: number) => ({ 'content-length': String(size) })

  await expect(read(request('{}', declared(LIMIT + 1)))).rejects.toThrow(RangeError)
  await expect(read(request('{}', declared(11)), 10)).rejects.toThrow(RangeError)
  expect(await read(request('{}'), 10)).toEqual({})
})

test('a missing, malformed or badly encoded body is refused', async () => {
  await expect(read(request(null))).rejects.toThrow(SyntaxError)
  await expect(read(request('{'))).rejects.toThrow(SyntaxError)
  await expect(read(request(new Uint8Array([0x22, 0xff, 0x22])))).rejects.toThrow(TypeError)
})
