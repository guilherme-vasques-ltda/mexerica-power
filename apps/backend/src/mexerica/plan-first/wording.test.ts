import { expect, test } from 'bun:test'

import { planFirstLead } from './wording'

test('an approved plan sends the Agent to the project, not to the copy that is gone', () => {
  const lead = planFirstLead({ stage: 'approved', version: 1, source: '/work/shop' })

  expect(lead).toContain('"/work/shop"')
  expect(lead).not.toContain('can only read')
})

test('a waiting plan only reads, and a request without a plan says nothing about it', () => {
  expect(planFirstLead({ stage: 'waiting', version: 1, source: '/work/shop' })).toContain(
    'can only read',
  )
  expect(planFirstLead(undefined)).toBe('')
})
