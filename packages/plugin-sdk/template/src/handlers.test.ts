import { createTestContext } from '@mexerica/plugin-sdk/testing'
import { expect, test } from 'bun:test'

import { createHandlers } from './handlers'
import { HELLO_TOOL, manifest } from './manifest'

test('the tool greets by name', async () => {
  const { ctx } = createTestContext(manifest)

  expect(await createHandlers(ctx)[HELLO_TOOL]!({ name: 'Ana' })).toEqual({
    greeting: 'Hello, Ana!',
  })
})

test('an empty name is refused', async () => {
  const { ctx } = createTestContext(manifest)

  await expect(createHandlers(ctx)[HELLO_TOOL]!({ name: ' ' })).rejects.toMatchObject({
    reason: 'invalid_input',
  })
})
