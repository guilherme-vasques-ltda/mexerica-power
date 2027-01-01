// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { CHECKS, ROOT } from './approval-cases.mjs'

test('every approval check still has its file', () => {
  for (const { app, file } of CHECKS) assert.ok(existsSync(path.join(ROOT, app, file)), file)
})
