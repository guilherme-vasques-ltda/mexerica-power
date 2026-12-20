import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseSkillApprovalCapabilities, parseSkillApprovalQueue } from './contract.ts'

const revision = 'a'.repeat(64)

test('approval shows only when the server announces it; an old server hides it', () => {
  assert.deepEqual(
    parseSkillApprovalCapabilities({
      skillApproval: 1,
      policies: ['allow', 'require_approval', 'block', 'someday'],
    }),
    ['allow', 'require_approval', 'block'],
  )
  assert.equal(parseSkillApprovalCapabilities({}), null)
  assert.equal(parseSkillApprovalCapabilities(null), null)
  assert.equal(parseSkillApprovalCapabilities({ skillApproval: 2, policies: [] }), null)
})

test('reads the queue, drops unreadable entries and reads an unknown policy as allow', () => {
  const queue = parseSkillApprovalQueue({
    policy: 'later',
    canDecide: true,
    pending: [
      {
        name: 'notes',
        requestedBy: 'u1',
        byBot: true,
        requestedAt: '2026-12-20T10:00:00.000Z',
        files: [{ key: 'skills/notes/SKILL.md', size: 12 }, { size: 3 }],
        revision,
      },
      { name: 'no-revision' },
      { name: 'bad', revision: 'xyz' },
    ],
  })

  assert.equal(queue.policy, 'allow')
  assert.equal(queue.canDecide, true)
  assert.deepEqual(queue.pending, [
    {
      name: 'notes',
      requestedBy: 'u1',
      byBot: true,
      requestedAt: '2026-12-20T10:00:00.000Z',
      files: [{ key: 'skills/notes/SKILL.md', size: 12 }],
      revision,
    },
  ])
})

test('a member reads the queue without the right to decide', () => {
  const queue = parseSkillApprovalQueue({ policy: 'require_approval', pending: [] })

  assert.equal(queue.policy, 'require_approval')
  assert.equal(queue.canDecide, false)
  assert.deepEqual(queue.pending, [])
})
