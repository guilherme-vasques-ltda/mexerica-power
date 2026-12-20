import assert from 'node:assert/strict'
import { test } from 'node:test'

import { navigationFromMentionTarget } from '../../../app/mentionNavigation.ts'

const team = '0123456789abcdef01234567'
const project = '11111111-1111-4111-8111-111111111111'
const deliverable = '22222222-2222-4222-8222-222222222222'

test('a cited deliverable opens its own page', () => {
  const navigation = navigationFromMentionTarget({
    type: 'deliverable',
    teamId: team,
    projectId: project,
    deliverableId: deliverable,
  })

  assert.ok(navigation)
  assert.equal(navigation.scope.kind, 'team')
  assert.ok(JSON.stringify(navigation).includes(deliverable))
})
