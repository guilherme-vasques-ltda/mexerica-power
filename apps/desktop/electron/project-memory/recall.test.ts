import assert from 'node:assert/strict'
import { test } from 'node:test'

import { overview } from './recall.ts'

import type { ProjectSource } from './sources.ts'

const readme = (text: string) => [{ path: 'README.md', hash: text, text }] as ProjectSource[]

test('the summary leaves out every HTML comment, nested or unclosed', () => {
  for (const text of [
    'Intro <!-- hidden --> line with enough text.',
    'Intro <!<!-- x -->-- hidden --> line with enough text.',
    'Intro line with enough text.\n\n<!-- never closed',
  ]) {
    const { summary } = overview(readme(text))

    assert.ok(!summary.includes('<!--'), summary)
    assert.ok(!summary.includes('hidden'), summary)
    assert.match(summary, /Intro/)
  }
})
