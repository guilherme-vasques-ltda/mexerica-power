import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const css = readFileSync(new URL('./berga-row.css', import.meta.url), 'utf8')

test('the row is neutral gray until selected, then on the brand tint, in both themes', () => {
  const base = css.slice(css.indexOf('.berga-row {'), css.indexOf('html.light .berga-row {'))

  assert.match(base, /--berga-color: var\(--color-text-primary\)/u)
  assert.doesNotMatch(base, /--color-action-primary/u)
  assert.match(base, /background: rgba\(var\(--berga-color\), var\(--berga-tint\)\)/u)
  assert.match(base, /inset 0 0 0 1px rgba\(var\(--berga-color\), var\(--berga-ring\)\)/u)
  assert.match(css, /html\.light \.berga-row \{/u)
  assert.match(
    css,
    /\.berga-row\[data-selected\] \{[^}]*--berga-color: var\(--color-action-primary\);[^}]*--berga-tint: 0\.3/su,
  )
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
