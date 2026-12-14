import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { CommandRows } from './CommandHistory'

test('command records are local text, show their folder and exit code and offer Stop only when running', () => {
  const base = { root: '/project', command: 'git diff -- "<tag>"', time: 1000 }
  const html = renderToStaticMarkup(
    <CommandRows
      rows={[
        { ...base, id: 'one', state: 'completed', exitCode: 7 },
        { ...base, id: 'two', state: 'running' },
      ]}
      stop={assert.fail}
    />,
  )

  assert.match(html, /This computer/u)
  assert.match(html, /\/project/u)
  assert.match(html, /Status: 7/u)
  assert.match(html, /&lt;tag&gt;/u)
  assert.doesNotMatch(html, /<tag>/u)
  assert.equal(html.match(/>Stop</gu)?.length, 1)
  assert.equal(renderToStaticMarkup(<CommandRows rows={[]} stop={assert.fail} />), '')
})
