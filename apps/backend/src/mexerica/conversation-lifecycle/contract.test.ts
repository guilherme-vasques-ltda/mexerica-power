import { describe, expect, test } from 'bun:test'

import {
  CONVERSATION_LIFECYCLE_EXAMPLE,
  CONVERSATION_LIFECYCLE_STATES,
  CONVERSATION_WAKE_REASONS,
} from './contract'
import { lifecycleOf } from './lifecycle'

import type { ConversationLifecycleStatus } from './contract'

describe('conversation lifecycle HTTP contract', () => {
  test('the shared example survives JSON as the exact field set the app expects', () => {
    const parsed = JSON.parse(
      JSON.stringify(CONVERSATION_LIFECYCLE_EXAMPLE),
    ) as ConversationLifecycleStatus

    expect(parsed).toEqual(CONVERSATION_LIFECYCLE_EXAMPLE)
    expect(Object.keys(parsed).sort((a, b) => a.localeCompare(b))).toEqual([
      'activeAutomations',
      'lifecycle',
    ])
    expect(Object.keys(parsed.lifecycle).sort((a, b) => a.localeCompare(b))).toEqual([
      'settledAt',
      'snoozedUntil',
      'wokeReason',
    ])
    expect(Object.keys(parsed.activeAutomations).sort((a, b) => a.localeCompare(b))).toEqual([
      'loops',
      'triggers',
    ])
    expect(CONVERSATION_LIFECYCLE_STATES).toEqual(['active', 'settled', 'snoozed'])
    expect(CONVERSATION_WAKE_REASONS).toEqual(['approval', 'question', 'failed'])
  })

  test('a server projection has exactly the fixture keys', () => {
    expect(Object.keys(lifecycleOf({}, 'u')).sort((a, b) => a.localeCompare(b))).toEqual(
      Object.keys(CONVERSATION_LIFECYCLE_EXAMPLE.lifecycle).sort((a, b) => a.localeCompare(b)),
    )
  })
})
