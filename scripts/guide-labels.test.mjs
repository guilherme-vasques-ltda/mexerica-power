import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { boldNames, guideLabels, OUTPUT, sectionOf } from './guide-labels.mjs'

test('the names Berga gives are the ones on the Desktop screens today', () => {
  assert.deepEqual(
    JSON.parse(readFileSync(OUTPUT, 'utf8')),
    guideLabels(),
    'Run node scripts/guide-labels.mjs',
  )
})

test('a section ends at the next heading of its level and a path names each place', () => {
  const guide = '# G\n## One\n**A → B**\n### Inside\n**C**\n## Two\n**D**'

  assert.deepEqual(boldNames(sectionOf(guide, 'One')), ['A', 'B', 'C'])
  assert.throws(() => sectionOf(guide, 'Three'))
})
