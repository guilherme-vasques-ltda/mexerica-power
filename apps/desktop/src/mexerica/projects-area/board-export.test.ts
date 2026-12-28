import assert from 'node:assert/strict'
import test from 'node:test'

import { boardHtml } from './board-export.ts'

test('the board includes only visible fields and treats names as plain text', () => {
  const task = { title: '<script>bad()</script>', who: 'A & B', sessionId: 'hidden' }
  const html = boardHtml('</title>', [{ name: '<img>', tasks: [task] }])

  assert.doesNotMatch(html, /hidden|<script|<img/)
  assert.match(html, /A &amp; B/)
  assert.match(html, /&lt;img&gt; · 1/)
  assert.match(html, /default-src 'none'/)
})
