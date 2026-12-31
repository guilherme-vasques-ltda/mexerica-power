import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Window } from 'happy-dom'

import { isHeavyDrawing } from './heavyDrawing.ts'

import type { HtmlParser } from '../../components/agent/artifacts/resourceHints.ts'

const parse: HtmlParser = (html) =>
  new new Window().DOMParser().parseFromString(html, 'text/html') as unknown as Document
const heavy = (svg: string) => isHeavyDrawing(svg, parse)

/** Parts that each repeat the one before. */
function nested(levels: number, times: number, repeat: (id: string) => string): string {
  const parts = ['<g id="p0"><rect width="1" height="1"/></g>']

  for (let i = 1; i < levels; i++) {
    const inner = repeat(`p${String(i - 1)}`).repeat(times)

    parts.push(`<g id="p${String(i)}">${inner}</g>`)
  }

  return `<svg xmlns="http://www.w3.org/2000/svg"><defs>${parts.join('')}</defs></svg>`
}

const use = (id: string) => `<use href="#${id}"/>`

test('a drawing that repeats parts of parts too many times is heavy', () => {
  assert.equal(heavy(nested(8, 10, use)), true)
  assert.equal(heavy(nested(3, 10, use)), false)
  assert.equal(heavy(nested(8, 10, (id) => `<g clip-path="url(#${id})"/>`)), true)
})

test('an ordinary drawing is not, even with many repeated icons or a part that repeats itself', () => {
  assert.equal(heavy('<svg><circle r="4"/></svg>'), false)
  assert.equal(
    heavy(`<svg><symbol id="a"><path d="M0 0"/></symbol>${'<use href="#a"/>'.repeat(2_000)}</svg>`),
    false,
  )
  assert.equal(heavy(`<svg><g id="a">${'<use href="#a"/>'.repeat(30)}</g></svg>`), false)
})

test('a picture of a drawing inside a drawing with many repeated parts is left as code', () => {
  const inner = '<image href="data:image/svg+xml,x"/>'

  assert.equal(heavy(`<svg>${inner}</svg>`), false)
  assert.equal(heavy(`<svg>${inner}${'<use href="#a"/>'.repeat(30)}</svg>`), true)
})

test('a page is not taken for a drawing by its own links, icon or background', () => {
  const links = '<a href="/x">x</a>'.repeat(25)
  const icon = '<link rel="icon" href="data:image/svg+xml,%3Csvg/%3E">'
  const text = '<p>x</p>'.repeat(2_000)

  assert.equal(heavy(`<html><head>${icon}</head><body>${links}</body></html>`), false)
  assert.equal(
    heavy(`<style>body{background:url("data:image/svg+xml,%3Csvg/%3E")}</style>${links}`),
    false,
  )
  assert.equal(heavy(`${'<a href="#c">x</a>'.repeat(30)}<main id="c">${text}</main>`), false)
  assert.equal(heavy(`<body>${links}${nested(8, 10, use)}</body>`), true)
})

test('a very long source is not read, and is left to the frame', () => {
  const source = `<svg>${'<use href="#a"/>'.repeat(30)}${' '.repeat(100_000)}</svg>`
  const read = () => assert.fail('read')

  assert.equal(isHeavyDrawing(source, read), false)
})
