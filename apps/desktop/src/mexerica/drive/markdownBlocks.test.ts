import assert from 'node:assert/strict'
import { test } from 'node:test'

import { listItems, splitBlocks } from './markdownBlocks.ts'

const rebuild = (source: string) => {
  const { blocks, tail } = splitBlocks(source)

  return blocks.map((block) => block.before + block.text).join('') + tail
}
const kinds = (source: string) => splitBlocks(source).blocks.map((block) => block.kind)

test('names tables, fences, lists and the rest', () => {
  const source =
    '# Title\n\nText\n- one\n- two\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n~~~\nx\n\ny\n~~~\n'

  assert.deepEqual(kinds(source), ['other', 'other', 'list', 'table', 'fence'])
  assert.equal(splitBlocks(source).blocks[4]?.text, '~~~\nx\n\ny\n~~~')
  assert.equal(rebuild(source), source)
})

test('keeps an indented fence whole and an unclosed one to the end', () => {
  assert.deepEqual(kinds('- a\n\n  ```\n  x\n\n  ```\n'), ['list', 'fence'])
  assert.deepEqual(kinds('```\na\n\n- b\n\n'), ['fence'])
  assert.equal(splitBlocks('```\na\n\n').tail, '\n\n')
})

test('is lossless with CRLF, no final line break and only blanks', () => {
  for (const source of ['', '\n', '  \r\n\t\n', 'a\r\n\r\nb', '- a\r\n- b\r\n', 'a\r', '\n\na'])
    assert.equal(rebuild(source), source, JSON.stringify(source))
})

test('each list item takes its continuation lines', () => {
  assert.deepEqual(listItems('- a\n  more\n  - child\r\n2. b'), [
    { before: '', text: '- a\n  more' },
    { before: '\n', text: '  - child' },
    { before: '\r\n', text: '2. b' },
  ])
})

test('random documents split without losing a character', () => {
  const parts = [
    'a',
    ' ',
    '\t',
    '\n',
    '\r\n',
    '\r',
    '- ',
    '1. ',
    '|',
    '---',
    '```',
    '~~~',
    '#',
    'é',
  ]
  let seed = 2675
  const random = (limit: number) => {
    seed = (seed * 48271) % 2147483647

    return seed % limit
  }

  for (let run = 0; run < 3000; run++) {
    const source = Array.from({ length: random(40) }, () => parts[random(parts.length)]).join('')

    assert.equal(rebuild(source), source, JSON.stringify(source))
    for (const block of splitBlocks(source).blocks) {
      const items = listItems(block.text)

      assert.equal(items.map((item) => item.before + item.text).join(''), block.text)
    }
  }
})
