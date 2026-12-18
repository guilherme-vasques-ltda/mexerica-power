import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { defaultRemarkPlugins, Streamdown } from 'streamdown'

import { messageRehypePlugins } from '../../lib/messageRehypePlugins.ts'

import { CALLOUT_TYPES, parseCalloutMarker, remarkCallouts } from './remarkCallouts.ts'

const remarkPlugins = [...Object.values(defaultRemarkPlugins), remarkCallouts]

function render(markdown: string): string {
  return renderToStaticMarkup(
    createElement(Streamdown, {
      mode: 'static',
      remarkPlugins,
      rehypePlugins: messageRehypePlugins,
      components: { a: ({ href, children }) => createElement('a', { href }, children) },
      children: markdown,
    }),
  )
}

test('parseCalloutMarker accepts all 5 GitHub types case-insensitively with optional title', () => {
  for (const type of CALLOUT_TYPES) {
    assert.deepEqual(parseCalloutMarker(`[!${type.toUpperCase()}]`), { type })
    assert.deepEqual(parseCalloutMarker(`[!${type}] Custom title`), {
      type,
      title: 'Custom title',
    })
  }
  assert.equal(parseCalloutMarker('[!FOO]'), null)
  assert.equal(parseCalloutMarker('[!NO'), null)
  assert.equal(parseCalloutMarker('Just text'), null)
})

test('remarkCallouts marks all 5 callout types and strips the marker from the body', () => {
  for (const type of CALLOUT_TYPES) {
    const html = render(`> [!${type.toUpperCase()}]\n> Body for ${type}.`)

    assert.match(html, new RegExp(`data-callout="${type}"`))
    assert.match(html, new RegExp(`Body for ${type}\\.`))
    assert.doesNotMatch(html, /\[!/)
  }
})

test('remarkCallouts preserves custom title and nested markdown (lists, code, links)', () => {
  const html = render(
    [
      '> [!TIP] Shortcut',
      '> Use `Cmd+K` or check [docs](https://example.com):',
      '> - Item one',
      '> - Item two',
    ].join('\n'),
  )

  assert.match(html, /data-callout="tip"/)
  assert.match(html, /data-callout-title="Shortcut"/)
  assert.match(html, /<code[^>]*>Cmd\+K<\/code>/)
  assert.match(html, /href="https:\/\/example\.com"/)
  assert.match(html, /<li[^>]*>Item one<\/li>/)
})

test('remarkCallouts handles nested callouts and leaves unknown or incomplete markers as plain blockquotes', () => {
  const nested = render('> [!NOTE]\n> Outer\n>\n> > [!WARNING]\n> > Inner')

  assert.match(nested, /data-callout="note"/)
  assert.match(nested, /data-callout="warning"/)

  const unknown = render('> [!FOO]\n> Should stay a normal quote')

  assert.doesNotMatch(unknown, /data-callout=/)
  assert.match(unknown, /\[!FOO\]/)

  const incomplete = render('> [!WARN')

  assert.doesNotMatch(incomplete, /data-callout=/)
  assert.match(incomplete, /\[!WARN/)

  const plain = render('> Plain quote line')

  assert.doesNotMatch(plain, /data-callout=/)
  assert.match(plain, /Plain quote line/)
})

test('callout sanitizer rejects unknown data-callout values and strips unsafe attributes', () => {
  const html = render(
    '<blockquote data-callout="evil" onclick="alert(1)">Bad</blockquote><a href="javascript:alert(1)">x</a>',
  )

  assert.doesNotMatch(html, /data-callout="evil"/)
  assert.doesNotMatch(html, /onclick=/)
  assert.doesNotMatch(html, /javascript:/)
})
