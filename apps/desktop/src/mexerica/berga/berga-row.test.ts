import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const css = readFileSync(new URL('./berga-row.css', import.meta.url), 'utf8')

test('the row is always on the brand tint, in both themes, and deeper when selected', () => {
  assert.match(
    css,
    /\.berga-row \{[^}]*background: rgba\(var\(--color-action-primary\), var\(--berga-tint\)\)/su,
  )
  assert.match(css, /html\.light \.berga-row \{/u)
  assert.match(css, /\.berga-row\[data-selected\] \{[^}]*--berga-tint: 0\.3/su)
  assert.match(css, /html\.light \.berga-row\[data-selected\] \{/u)
  assert.match(css, /inset 4px 0 0 rgb\(var\(--color-line-brand\)\)/u)
})

test('the animated edge shows only on hover or focus, and reduce motion stops it', () => {
  const hover = css.slice(css.indexOf('.berga-row:hover::before'), css.indexOf('@keyframes'))

  assert.match(hover, /\.berga-row:focus-within::before/u)
  assert.match(hover, /animation: berga-orbit/u)
  const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))

  assert.match(reduced, /animation: none/u)
  assert.doesNotMatch(reduced, /berga-orbit/u)
})
