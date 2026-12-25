import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import postcss from 'postcss'

const src = fileURLToPath(new URL('..', import.meta.url))

/**
 * Whether the selector matches any element at all below an ancestor with
 * `:has()`, as in `.page:has(.dragging) *`. Chromium cannot tell which
 * elements such a rule reaches, so each element inserted under that ancestor
 * restyles all of its descendants: one new token in a streaming code block
 * restyled the whole message. Mark the ancestor with a class or an attribute
 * from the code instead, or name the elements the rule is for.
 */
function restylesEveryDescendant(selector: string): boolean {
  let bare = selector

  // Arguments first, innermost out, so their spaces and names do not count below.
  while (/\([^()]*\)/.test(bare)) bare = bare.replace(/\([^()]*\)/g, '')
  const compounds = bare.trim().split(/\s*[>+~\s]\s*/)
  const subject = compounds.pop() ?? ''

  return (
    compounds.some((compound) => /:has(?![-\w])/.test(compound)) &&
    /^\*?$/.test(subject.replace(/::?[-\w]+/g, ''))
  )
}

test('finds a :has() ancestor over a universal subject, and nothing narrower', () => {
  for (const costly of [
    '.selectable:has(.react-draggable-dragging, .resizing) *',
    '.page:has(> .open) > .body *:not(.x)',
    '.page:has(.open) :hover',
  ]) {
    assert.equal(restylesEveryDescendant(costly), true, costly)
  }
  for (const narrow of [
    '.page:has(.open)',
    '.page:has(.open *)',
    '.page:has(.open)::after',
    '.page:has(.open) .list',
    '.page * .row:has(.open)',
    '.page *',
  ]) {
    assert.equal(restylesEveryDescendant(narrow), false, narrow)
  }
})

test('no stylesheet restyles every descendant of a :has() ancestor', () => {
  const files = globSync('**/*.css', { cwd: src })
  const costly: string[] = []

  for (const file of files) {
    postcss.parse(readFileSync(`${src}/${file}`, 'utf8')).walkRules((rule) => {
      costly.push(
        ...rule.selectors.filter(restylesEveryDescendant).map((found) => `${file}: ${found}`),
      )
    })
  }

  assert.ok(files.includes('index.css'))
  assert.deepEqual(costly, [])
})
