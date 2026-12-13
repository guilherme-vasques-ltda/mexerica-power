import { describe, expect, test } from 'bun:test'

import { keptByApp, refuseDeletingKept } from '@/mexerica/vault-kept'

// Run with: cd apps/backend && bun test src/mexerica/vault-kept.test.ts

describe('items the app keeps for itself', () => {
  test('only the private notes keyring prefix is kept', () => {
    expect(keptByApp('mexerica.project-notes.team-1')).toBe(true)
    expect(keptByApp('mexerica.project-notes.')).toBe(true)
    for (const name of [
      'token',
      'mexerica.project-notes',
      'Mexerica.project-notes.t',
      'x.mexerica.project-notes.t',
    ])
      expect(keptByApp(name)).toBe(false)
  })

  test('deleting one is refused with its own code; any other name passes', () => {
    expect(() => refuseDeletingKept('mexerica.project-notes.team-1')).toThrow(
      expect.objectContaining({ status: 403, code: 'vault_item_kept' }),
    )
    expect(() => refuseDeletingKept('token')).not.toThrow()
  })
})
