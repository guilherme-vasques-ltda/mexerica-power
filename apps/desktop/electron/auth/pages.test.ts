import assert from 'node:assert/strict'
import { test } from 'node:test'

import { errorPage, mfaHtml, passkeyDoneHtml, successHtml } from './pages.ts'

test('each sign-in tab shows its Mexeriquinha, a way back to the app and both themes', () => {
  for (const html of [
    successHtml(),
    mfaHtml(),
    passkeyDoneHtml(),
    errorPage('Something went wrong.'),
  ]) {
    assert.match(html, /<img src="data:image\/png;base64,[A-Za-z0-9+/=]+" alt="" \/>/)
    assert.match(html, /<a class="primary" href="mexerica:\/\/open">/)
    assert.match(html, /prefers-color-scheme:dark/)
    assert.doesNotMatch(html, /Nuphos/)
  }
})

test('a failure tab escapes the message it is given', () => {
  const html = errorPage('<script>alert(1)</script>')

  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.ok(!html.toLowerCase().includes('<script'))
})
