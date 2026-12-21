import { expect, test } from 'bun:test'

import { mcpCallAuditActive, mcpCallAuditCapabilities } from './capabilities'

test('announces the audit only when it is on, so an app and an older server agree', () => {
  expect(mcpCallAuditCapabilities(true)).toEqual({ mcpCallAudit: 1 })
  expect(mcpCallAuditCapabilities(false)).toEqual({})
})

test('active needs the flag and a shared write limit', () => {
  expect(mcpCallAuditActive(true, true)).toBe(true)
  expect(mcpCallAuditActive(true, false)).toBe(false)
  expect(mcpCallAuditActive(false, true)).toBe(false)
})
