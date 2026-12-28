import assert from 'node:assert/strict'
import { test } from 'node:test'

import { solidIconFiles } from './solidIconMigration.ts'

test('Desktop source files never use FontAwesome solid UI imports', () => {
  assert.deepEqual(solidIconFiles(), [])
})
