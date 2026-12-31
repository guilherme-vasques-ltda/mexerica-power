import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Window } from 'happy-dom'

import { svgSize } from './svgSize.ts'

import type { HtmlParser } from '../../components/agent/artifacts/resourceHints.ts'

const parse: HtmlParser = (html) =>
  new new Window().DOMParser().parseFromString(html, 'text/html') as unknown as Document

test('a drawing has the size it asks for, or the shape of its view', () => {
  const size = (attributes: string) => svgSize(`<svg ${attributes}></svg>`, parse)

  assert.deepEqual(size('width="300" height="120px"'), { width: 300, height: 120 })
  assert.deepEqual(size('viewBox="0 0 160 80"'), { width: 512, height: 256 })
  assert.deepEqual(size('width="100%" height="100%" viewBox="0,0,20,40"'), {
    width: 256,
    height: 512,
  })
  assert.deepEqual(size('width="200" viewBox="0 0 160 80"'), { width: 200, height: 100 })
  assert.deepEqual(size('viewBox="0 0 x 0"'), { width: 512, height: 512 })
  assert.deepEqual(size('viewBox="0 0 Infinity 1"'), { width: 512, height: 512 })
  assert.deepEqual(size('width="99999999999" height="49999999999.5"'), {
    width: 10_000,
    height: 5000,
  })
  assert.deepEqual(size('width="9999999" height="1"'), { width: 10_000, height: 1 })
})

test('only the start of a drawing is read for its size', () => {
  let read = 0
  const svg = `<?xml version="1.0"?>${' '.repeat(50_000)}<svg width="30" height="20">${'<b>'.repeat(50_000)}`
  const size = svgSize(svg, (html) => {
    read = html.length

    return parse(html)
  })

  assert.deepEqual(size, { width: 30, height: 20 })
  assert.ok(read <= 10_000)
})
