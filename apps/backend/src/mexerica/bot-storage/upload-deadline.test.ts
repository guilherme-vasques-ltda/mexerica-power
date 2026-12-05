import { expect, test } from 'bun:test'

import { withDeadline } from './upload-deadline'

test('a body still sending at its deadline fails instead of finishing later', async () => {
  const slow = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([1]))
    },
  })
  const reader = withDeadline(slow, 30).getReader()

  expect((await reader.read()).value).toEqual(new Uint8Array([1]))
  await expect(reader.read()).rejects.toThrow('The upload took too long')
})

test('a body that ends in time passes through whole', async () => {
  const body = new Blob(['abc']).stream()

  expect(await new Response(withDeadline(body, 1000)).text()).toBe('abc')
})
