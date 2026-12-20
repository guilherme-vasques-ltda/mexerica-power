import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  heldForApproval,
  parseSkillApprovalCapabilities,
  parseSkillApprovalQueue,
} from './contract.ts'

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
      kind: 'new',
      requestedBy: 'u1',
      byBot: true,
      requestedAt: '2026-12-20T10:00:00.000Z',
      files: [{ key: 'skills/notes/SKILL.md', size: 12 }],
      changes: [],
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

test('reads a held change as a new version with what it changes', () => {
  const queue = parseSkillApprovalQueue({
    policy: 'require_approval',
    canDecide: true,
    pending: [
      {
        name: 'notes',
        kind: 'edit',
        requestedBy: 'u2',
        byBot: false,
        requestedAt: '2026-12-20T11:00:00.000Z',
        files: [{ key: 'skills/notes/SKILL.md', size: 20 }],
        changes: [
          { key: 'skills/notes/SKILL.md', change: 'changed' },
          { key: 'skills/notes/extra.md', change: 'added' },
          { key: 'skills/notes/old.md', change: 'removed' },
          { key: 'skills/notes/odd.md', change: 'renamed' },
          { change: 'added' },
        ],
        revision,
      },
      { name: 'later', kind: 'someday', revision },
    ],
  })

  assert.deepEqual(
    queue.pending.map((skill) => [skill.name, skill.kind]),
    [
      ['notes', 'edit'],
      ['later', 'new'],
    ],
  )
  assert.deepEqual(queue.pending[0]?.changes, [
    { key: 'skills/notes/SKILL.md', change: 'changed' },
    { key: 'skills/notes/extra.md', change: 'added' },
    { key: 'skills/notes/old.md', change: 'removed' },
  ])
})

test('a saved file marked pending went to the queue; a normal save did not', () => {
  assert.equal(heldForApproval({ key: 'skills/notes/SKILL.md', pendingApproval: true }), true)
  assert.equal(heldForApproval({ key: 'skills/notes/SKILL.md', etag: 'e1' }), false)
  assert.equal(heldForApproval(null), false)
})
