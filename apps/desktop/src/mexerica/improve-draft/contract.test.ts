// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  formatCharDelta,
  readImproveDraft,
  readImproveDraftEnvelope,
  readImproveDraftList,
} from './contract.ts'

const sampleDraft = {
  id: '11111111-2222-4333-8444-555555555555',
  sourceSessionId: 'task:1',
  revision: 1,
  track: 'workflow',
  target: 'skill',
  status: 'pending',
  title: 'Verify totals before sending',
  rationale: 'Prevent arithmetic mistakes.',
  evidence: 'Turn 3 summed incorrectly.',
  currentText: 'Draft reply.',
  proposedText: 'Check totals.\nDraft reply.',
  diff: {
    lines: [
      { kind: 'add', text: 'Check totals.' },
      { kind: 'context', text: 'Draft reply.' },
    ],
    truncated: false,
  },
  stats: {
    beforeChars: 12,
    afterChars: 26,
    charDelta: 14,
    addedLines: 1,
    removedLines: 0,
    bloatWarning: false,
  },
  bloatWarning: false,
  recommendSkill: false,
  securityStatus: 'pass',
  securityReason: null,
  advisories: [],
  contentDigest: 'a'.repeat(64),
  createdAt: '2026-12-19T18:00:00.000Z',
  decidedAt: null,
}

test('readImproveDraft validates envelopes, lists, and rejects malformed payloads', () => {
  assert.deepEqual(readImproveDraft(sampleDraft), sampleDraft)
  assert.deepEqual(readImproveDraftEnvelope({ version: 1, draft: sampleDraft }), sampleDraft)
  assert.deepEqual(readImproveDraftList({ version: 1, drafts: [sampleDraft] }), [sampleDraft])

  for (const invalid of [
    null,
    {},
    { ...sampleDraft, track: 'unknown' },
    { ...sampleDraft, target: 'other' },
    { ...sampleDraft, status: 'auto_applied' },
    { ...sampleDraft, securityStatus: 'unknown' },
    { ...sampleDraft, revision: 0 },
    { ...sampleDraft, diff: { lines: [{ kind: 'bad', text: 'x' }], truncated: false } },
    { ...sampleDraft, stats: { beforeChars: '12' } },
  ]) {
    assert.equal(readImproveDraft(invalid), null)
  }

  assert.equal(readImproveDraftEnvelope({ version: 2, draft: sampleDraft }), null)
  assert.equal(readImproveDraftList({ version: 1, drafts: [sampleDraft, {}] }), null)
})

test('formatCharDelta formats positive, zero, and negative character deltas', () => {
  assert.equal(formatCharDelta(42), '+42')
  assert.equal(formatCharDelta(0), '0')
  assert.equal(formatCharDelta(-15), '-15')
})
