import { describe, expect, test } from 'bun:test'

import { assertReadsHolder } from './validate'

const reads = { kind: 'reads' }
const exec = { kind: 'exec' }

describe('who may change a saved check by reads', () => {
  test('the human owner may', () => {
    expect(() => assertReadsHolder(reads, 'owner', 'owner')).not.toThrow()
    expect(() => assertReadsHolder(reads, { userId: 'owner' }, 'owner')).not.toThrow()
  })

  test('a Bot, an agent token or another member may not, a draft included', () => {
    for (const actor of [
      { userId: 'owner', agentCaller: true as const },
      { userId: 'owner', sessionId: 'task' },
      'someone-else',
      { userId: 'someone-else' },
    ])
      expect(() => assertReadsHolder(reads, actor, 'owner')).toThrow(
        expect.objectContaining({ status: 403, code: 'gate_owner_consent_required' }),
      )
  })

  test('another kind of check, or none, is not this rule’s business', () => {
    expect(() =>
      assertReadsHolder(exec, { userId: 'owner', agentCaller: true }, 'owner'),
    ).not.toThrow()
    expect(() => assertReadsHolder(undefined, 'someone-else', 'owner')).not.toThrow()
  })
})
