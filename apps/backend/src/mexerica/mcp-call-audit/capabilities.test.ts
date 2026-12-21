import { expect, test } from 'bun:test'

import { mcpCallAuditCapabilities } from './capabilities'

test('announces the audit only when it is on, so an app and an older server agree', () => {
  expect(mcpCallAuditCapabilities(true)).toEqual({ mcpCallAudit: 1 })
  expect(mcpCallAuditCapabilities(false)).toEqual({})
})
