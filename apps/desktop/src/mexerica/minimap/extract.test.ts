import assert from 'node:assert/strict'
import test from 'node:test'

import { activeIndexAt, extractDocumentHeadings, MIN_MINIMAP_ITEMS } from './extract.ts'

test('document headings keep h1 to h3 in order and drop code blocks and deeper levels', () => {
  const markdown = [
    '# Plano da vitrine',
    '',
    'Introdução.',
    '',
    '## O que muda',
    '',
    '### Detalhe com **negrito** e `code`',
    '',
    '#### Fundo demais',
    '',
    '```md',
    '# Isto é código',
    '```',
    '',
    '~~~',
    '## Também é código',
    '~~~',
    '',
    '## Fim ##',
    '',
    '#hashtag',
  ].join('\n')

  const headings = extractDocumentHeadings(markdown)

  assert.deepEqual(
    headings.map((item) => [item.level, item.title]),
    [
      [1, 'Plano da vitrine'],
      [2, 'O que muda'],
      [3, 'Detalhe com negrito e code'],
      [2, 'Fim'],
    ],
  )
  assert.equal(new Set(headings.map((item) => item.id)).size, headings.length)
})

test('document heading extraction accepts windows line endings and ignores empty headings', () => {
  const headings = extractDocumentHeadings('# Um\r\n##   \r\n### Três ###\r\n')

  assert.deepEqual(
    headings.map((item) => [item.level, item.title]),
    [
      [1, 'Um'],
      [3, 'Três'],
    ],
  )
})

test('the active index follows the heading at the top of what is visible', () => {
  const rects = [
    { top: -120, bottom: -20 },
    { top: 80, bottom: 180 },
    { top: 240, bottom: 340 },
  ]

  assert.equal(activeIndexAt(rects, 16, 400), 1)
  assert.equal(activeIndexAt(rects, 200, 400), 2)
  assert.equal(activeIndexAt([], 16, 400), 0)
  assert.equal(activeIndexAt([null, { top: 80, bottom: 180 }], 16, 400), 1)
  assert.equal(activeIndexAt([{ top: 500, bottom: 600 }], 16, 400), 0)
})

test('the document map needs at least three headings', () => {
  assert.equal(MIN_MINIMAP_ITEMS, 3)
})
