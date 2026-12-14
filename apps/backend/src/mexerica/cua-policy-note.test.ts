import { describe, expect, test } from 'bun:test'

import { localCuaToolModule } from '@/lib/claude-code-preview/preview-tools/local-cua'

import { CUA_POLICY_NOTE } from './cua-policy-note'

describe('local_cua tells the model about the computer-side guard (MEP-712)', () => {
  const description = String(
    (localCuaToolModule.definitions[0] as { description?: string }).description,
  )

  test('the note names observe mode, app control and the refused apps', () => {
    expect(CUA_POLICY_NOTE).toMatch(/observe/)
    expect(CUA_POLICY_NOTE).toMatch(/password/i)
    expect(CUA_POLICY_NOTE).toMatch(/allowed apps/i)
  })

  test('the tool description carries the note', () => {
    expect(description).toContain(CUA_POLICY_NOTE)
  })
})
