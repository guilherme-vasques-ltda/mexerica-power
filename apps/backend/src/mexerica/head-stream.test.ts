import { expect, test } from 'bun:test'

import { Hono } from 'hono'

/**
 * A HEAD request runs the GET handler and drops its body. When that body is a stream, the
 * handler must be told to stop, or each HEAD leaves one more stream running (GHSA-mw99-gmf7-9h45).
 */
test('a HEAD request on a streaming route ends its stream', async () => {
  let cancelled = false
  const app = new Hono()

  app.get(
    '/events',
    () =>
      new Response(
        new ReadableStream({
          pull: (controller) => {
            controller.enqueue(new Uint8Array([1]))
          },
          cancel: () => {
            cancelled = true
          },
        }),
      ),
  )
  const res = await app.request('/events', { method: 'HEAD' })

  expect(res.status).toBe(200)
  expect(res.body).toBeNull()
  await Bun.sleep(0)
  expect(cancelled).toBe(true)
})
