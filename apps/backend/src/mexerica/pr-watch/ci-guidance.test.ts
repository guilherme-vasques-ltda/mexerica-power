import { expect, test } from 'bun:test'

import { ciGuidance } from './ci-guidance'

const summary = (failed: string) => `GitHub CI finished on aaaaaaa: failed (${failed}).`

const table: [string, string, string[]][] = [
  ['boat runner', 'Backend (boat-4x)', ['Boat', 'out of memory']],
  ['instabox runner', 'Tests / instabox-large', ['InstaBox', '137']],
  ['nomac runner', 'iOS (nomac)', ['NoMac']],
  ['case-insensitive', 'BOAT tests', ['Boat']],
]

for (const [label, name, expected] of table)
  test(`names the provider for a ${label}`, () => {
    const text = ciGuidance(summary(name))

    for (const word of expected) expect(text.toLowerCase()).toContain(word.toLowerCase())
    expect(text).toContain('gh run view --log-failed')
    expect(text).toContain('gh run rerun --failed')
    expect(text).toContain('tell the person which job to re-run')
  })

test('lists each provider once when several jobs failed', () => {
  const text = ciGuidance(summary('Backend (boat), iOS (nomac), Lint'))

  expect(text).toContain('Failing checks run on Boat, NoMac.')
})

test('stays silent without a provider check', () => {
  expect(ciGuidance(summary('Backend, Lint (ubuntu-latest)'))).toBe('')
  expect(ciGuidance(summary('Sailboat unit tests, nomacro lint'))).toBe('')
  expect(ciGuidance('GitHub CI finished on aaaaaaa: passed.')).toBe('')
  expect(ciGuidance('')).toBe('')
})
