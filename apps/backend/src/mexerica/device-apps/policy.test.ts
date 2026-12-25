import { describe, expect, test } from 'bun:test'

import { DEVICE_APP_OPERATIONS, decideAccess, operationKind } from './policy'
import { DEVICE_APP_IDS } from './types'

describe('what a bot may do on a device app (decision of 05/12)', () => {
  test('without a grant nothing runs, not even a read', () => {
    for (const kind of ['read', 'create', 'change', 'location'] as const)
      expect(decideAccess(kind, null)).toEqual({ decision: 'deny', reason: 'no_grant' })
  })

  test('reading runs at once with read access', () => {
    expect(decideAccess('read', 'read')).toEqual({ decision: 'allow' })
    expect(decideAccess('read', 'readWrite')).toEqual({ decision: 'allow' })
  })

  test('creating runs at once only with write access', () => {
    expect(decideAccess('create', 'read')).toEqual({ decision: 'deny', reason: 'read_only' })
    expect(decideAccess('create', 'readWrite')).toEqual({ decision: 'allow' })
  })

  test('editing, completing and deleting ask with a card every time', () => {
    expect(decideAccess('change', 'read')).toEqual({ decision: 'deny', reason: 'read_only' })
    expect(decideAccess('change', 'readWrite')).toEqual({ decision: 'card' })
  })

  test('the location asks with a card every time', () => {
    expect(decideAccess('location', 'read')).toEqual({ decision: 'card' })
    expect(decideAccess('location', 'readWrite')).toEqual({ decision: 'card' })
  })

  test('every app has its operations; an unknown or inherited name is none', () => {
    for (const app of DEVICE_APP_IDS)
      expect(Object.keys(DEVICE_APP_OPERATIONS[app]).length).toBeGreaterThan(0)
    expect(operationKind('calendar', 'update_event')).toBe('change')
    expect(operationKind('reminders', 'create_reminder')).toBe('create')
    expect(operationKind('contacts', 'delete_contact')).toBeNull()
    expect(operationKind('health', 'daily_summary')).toBe('read')
    expect(operationKind('health', 'raw_samples')).toBeNull()
    expect(operationKind('notes', 'toString')).toBeNull()
    expect(operationKind('notes', 'run_script')).toBeNull()
  })
})
