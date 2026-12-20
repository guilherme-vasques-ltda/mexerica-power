import assert from 'node:assert/strict'
import test from 'node:test'

import { Window } from 'happy-dom'

import { anchorOfSelection, rangeOfAnchor } from './commentRanges.ts'

const article = (html: string) => {
  const dom = new Window()
  const root = dom.document.createElement('article')

  root.innerHTML = html
  dom.document.body.appendChild(root)

  return { dom, root: root as unknown as HTMLElement }
}

test('a selection across formatting becomes the quote with the text around it', () => {
  const { dom, root } = article('<p>Abrir a <strong>loja nova</strong> em março.</p>')
  const strong = root.querySelector('strong') as HTMLElement
  const range = dom.document.createRange() as unknown as Range

  range.setStart(strong.firstChild as Node, 0)
  range.setEnd(root.querySelector('p')?.lastChild as Node, 3)

  assert.deepEqual(anchorOfSelection(root, range), {
    quote: 'loja nova em',
    prefix: 'Abrir a ',
    suffix: ' março.',
  })
})

test('a selection outside the text, empty or without words holds nothing', () => {
  const { dom, root } = article('<p>Primeiro passo — fim.</p>')
  const outside = dom.document.createElement('p')

  outside.textContent = 'fora'
  dom.document.body.appendChild(outside)
  const elsewhere = dom.document.createRange() as unknown as Range

  elsewhere.selectNodeContents(outside as unknown as Node)
  assert.equal(anchorOfSelection(root, elsewhere), null)
  assert.equal(anchorOfSelection(root, null), null)
  const dash = dom.document.createRange() as unknown as Range
  const text = root.querySelector('p')?.firstChild as Node

  dash.setStart(text, 15)
  dash.setEnd(text, 17)
  assert.equal(anchorOfSelection(root, dash), null)
})

test('an anchor finds its passage again, the repeated one by the text around it', () => {
  const { root } = article('<p>Revisar o preço.</p><p>Depois, revisar o <em>preço</em> final.</p>')
  const range = rangeOfAnchor(root, {
    quote: 'revisar o preço',
    prefix: 'Depois, ',
    suffix: ' final',
  })

  assert.equal(range?.toString(), 'revisar o preço')
  assert.equal(range?.startContainer.parentElement?.tagName, 'P')
  assert.equal(range?.startOffset, 8)
})

test('a passage that left the text has no range', () => {
  const { root } = article('<p>Outro texto.</p>')

  assert.equal(rangeOfAnchor(root, { quote: 'loja nova', prefix: '', suffix: '' }), null)
})
