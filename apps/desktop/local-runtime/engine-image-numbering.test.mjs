import assert from 'node:assert/strict'
import { test } from 'node:test'

import { projectResponsesImages } from './mexerica/engine/responses-images.mjs'

test('images keep their order across a payload limit, a retry, and a compacted prefix', () => {
  const small = { type: 'input_image', image_url: 'data:image/png;base64,YQ==' }
  const large = { ...small, image_url: 'data:image/png;base64,' + 'A'.repeat(24 * 1024 * 1024) }
  const raw = [
    { role: 'user', content: [large] },
    { role: 'user', content: [small, small] },
  ]

  const first = projectResponsesImages(raw, false)
  assert.equal(first.omitted, true)
  assert.match(first.input[0].content[0].text, /^Image 1\. .*omitted/u)
  assert.equal(first.input[0].content.length, 1)
  assert.deepEqual(first.input[1].content, [
    { type: 'input_text', text: 'Image 2.' },
    small,
    { type: 'input_text', text: 'Image 3.' },
    small,
  ])
  const retry = projectResponsesImages(raw, true)
  assert.equal(retry.omitted, true)
  assert.deepEqual(
    retry.input.flatMap(({ content }) => content.map(({ text }) => text.split('.')[0])),
    ['Image 1', 'Image 2', 'Image 3'],
  )
  assert.deepEqual(projectResponsesImages(raw.slice(1), false, 1).input, [first.input[1]])
  assert.deepEqual(raw[0].content, [large])
  assert.deepEqual(raw[1].content, [small, small])
})
