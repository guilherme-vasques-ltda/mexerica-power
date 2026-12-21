import { expect, test } from 'bun:test'

import { planEvidence } from './plan-evidence'

import type { PlanEvidence } from './plan-evidence'

const bound = { sessionId: 'session', turnKey: 'turn', proposalId: 'proposal' }
const record: PlanEvidence = {
  ...bound,
  v: 1,
  events: [{ seq: 1, name: 'plugin_propose' }],
  end: { lastSeq: 1, proposalId: bound.proposalId },
}

test('derives closure and continuity from an exact record for this proposal', () => {
  expect(planEvidence(record, bound)).toEqual(record)
  expect(planEvidence({ ...record, complete: true, closed: true }, bound)).toBeUndefined()
  for (const bad of [
    undefined,
    { ...record, sessionId: 'other' },
    { ...record, turnKey: 'other' },
    { ...record, proposalId: 'other' },
    { ...record, v: 2 },
    { ...record, end: undefined },
    { ...record, end: { ...record.end, proposalId: 'other' } },
    { ...record, end: { ...record.end, lastSeq: 2 } },
    { ...record, events: [{ seq: 2, name: 'plugin_propose' }] },
    { ...record, events: [{ seq: 1, name: 'channel_read' }, ...record.events] },
    { ...record, events: [...record.events, { seq: 2, name: 'plugin_propose' }] },
    { ...record, events: [...record.events, { seq: 2, name: 'channel_post' }] },
    {
      ...record,
      events: [
        { seq: 1, name: 'unknown' },
        { seq: 2, name: 'plugin_propose' },
      ],
    },
  ])
    expect(planEvidence(bad, bound)).toBeUndefined()
})

test('keeps previous native actions for the server policy to evaluate', () => {
  const withRead: PlanEvidence = {
    ...record,
    events: [
      { seq: 1, name: 'channel_read' },
      { seq: 2, name: 'plugin_propose' },
    ],
    end: { ...record.end, lastSeq: 2 },
  }

  expect(planEvidence(withRead, bound)).toEqual(withRead)
})
