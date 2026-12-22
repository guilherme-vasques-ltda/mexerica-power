// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { redactSecrets } from './scan'

const marks = () => performance.getEntriesByType('mark').length

test('scans leave no performance marks behind', async () => {
  const before = marks()

  for (let i = 0; i < 20; i++) await redactSecrets(`ordinary text ❤️ ${i}`)

  expect(marks()).toBe(before)
})
