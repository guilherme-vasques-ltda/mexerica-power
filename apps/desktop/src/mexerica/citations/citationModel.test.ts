// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  composeMessageWithCitations,
  createCitationItem,
  formatCitationLabel,
  formatCitationPlainText,
  normalizeLineRange,
  sanitizeCitationText,
  truncateSurrogateSafe,
} from './citationModel.ts'

test('normalizeLineRange enforces positive integers and swaps reversed ranges', () => {
  assert.deepEqual(normalizeLineRange(10, 4), { startLine: 4, endLine: 10 })
  assert.deepEqual(normalizeLineRange(0, -3), { startLine: 1, endLine: 1 })
  assert.deepEqual(normalizeLineRange(2.9, 5.2), { startLine: 2, endLine: 5 })
  assert.deepEqual(normalizeLineRange(NaN, 3), { startLine: 1, endLine: 3 })
})

test('sanitizeCitationText normalizes CRLF, strips control chars, and trims outer blank lines', () => {
  assert.equal(
    sanitizeCitationText('\r\n\n  hello\u0007\tworld\r\nfoo\u001bbar  \n\n'),
    '  hello\tworld\nfoobar  ',
  )
})

test('truncateSurrogateSafe never splits UTF-16 surrogate pairs and respects maxLines', () => {
  // 😀 is 2 UTF-16 code units (high + low surrogate)
  const sample = 'a😀b'
  const cut = truncateSurrogateSafe(sample, 2, 10)

  assert.equal(cut, 'a…')

  const multiline = Array.from({ length: 25 }, (_, i) => `line ${i + 1}`).join('\n')
  const truncatedLines = truncateSurrogateSafe(multiline, 600, 20)

  assert.equal(truncatedLines.endsWith('…'), true)
  assert.equal(truncatedLines.split('\n').length, 20)
})

test('createCitationItem rejects empty excerpts and caps comments', () => {
  assert.equal(
    createCitationItem({
      source: { kind: 'file', filePath: 'a.ts', startLine: 1, endLine: 2 },
      excerpt: '   \n\t\n  ',
    }),
    null,
  )

  const longComment = 'c'.repeat(600)
  const item = createCitationItem(
    {
      source: { kind: 'file', filePath: 'src/app.ts', startLine: 12, endLine: 5 },
      excerpt: 'const x = 1\nconst y = 2',
      comment: longComment,
    },
    'id-1',
    12345,
  )

  assert.ok(item)
  assert.equal(item.id, 'id-1')
  assert.equal(item.createdAt, 12345)
  assert.deepEqual(item.source, {
    kind: 'file',
    filePath: 'src/app.ts',
    startLine: 5,
    endLine: 12,
  })
  assert.equal(item.comment?.length, 501) // 500 + ellipsis
})

test('formatCitationLabel formats file, diff, and plan sources', () => {
  assert.equal(
    formatCitationLabel({ kind: 'file', filePath: 'src/a.ts', startLine: 7, endLine: 7 }),
    'src/a.ts:L7',
  )
  assert.equal(
    formatCitationLabel({ kind: 'diff', filePath: 'src/a.ts', startLine: 7, endLine: 10 }),
    'src/a.ts:L7-L10',
  )
  assert.equal(formatCitationLabel({ kind: 'plan', planTitle: 'Rollout' }), 'Rollout')
  assert.equal(
    formatCitationLabel({ kind: 'plan', planTitle: 'Rollout', section: 'Risks' }),
    'Rollout — Risks',
  )
})

test('formatCitationPlainText and composeMessageWithCitations produce deterministic fallback', () => {
  const fileItem = createCitationItem(
    {
      source: { kind: 'file', filePath: 'src/foo.ts', startLine: 10, endLine: 11 },
      excerpt: 'const a = 1\nconst b = 2',
      comment: 'Rename these',
    },
    'c1',
    1,
  )!
  const diffItem = createCitationItem(
    {
      source: { kind: 'diff', filePath: 'src/bar.ts', startLine: 3, endLine: 3 },
      excerpt: '+return true',
    },
    'c2',
    2,
  )!
  const planItem = createCitationItem(
    {
      source: { kind: 'plan', planTitle: 'Auth migration', section: 'Phase 1' },
      excerpt: 'Enable dual read',
      comment: 'Keep for 24h',
    },
    'c3',
    3,
  )!

  assert.equal(
    formatCitationPlainText(fileItem),
    '> `src/foo.ts:L10-L11`\n> const a = 1\n> const b = 2\nComment: Rename these',
  )
  assert.equal(formatCitationPlainText(diffItem), '> [Diff] `src/bar.ts:L3`\n> +return true')
  assert.equal(
    formatCitationPlainText(planItem),
    '> [Plan] Auth migration — Phase 1\n> Enable dual read\nComment: Keep for 24h',
  )

  assert.equal(composeMessageWithCitations([], 'just text'), 'just text')
  assert.equal(
    composeMessageWithCitations([fileItem, diffItem], '  Please review  '),
    [
      'Please review',
      '> `src/foo.ts:L10-L11`\n> const a = 1\n> const b = 2\nComment: Rename these',
      '> [Diff] `src/bar.ts:L3`\n> +return true',
    ].join('\n\n'),
  )
  // Slash commands and @mention offsets stay at index 0 when citations are appended.
  assert.equal(
    composeMessageWithCitations([diffItem], '/review check this'),
    '/review check this\n\n> [Diff] `src/bar.ts:L3`\n> +return true',
  )
  assert.equal(
    formatCitationLabel({ kind: 'file', filePath: 'docs/guide.md', section: 'Setup' }),
    'docs/guide.md — Setup',
  )
  assert.equal(formatCitationLabel({ kind: 'file', filePath: 'docs/guide.md' }), 'docs/guide.md')
  assert.equal(
    composeMessageWithCitations([diffItem], ''),
    '> [Diff] `src/bar.ts:L3`\n> +return true',
  )
})
