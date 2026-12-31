import assert from 'node:assert/strict'
import { test } from 'node:test'

import { changeBlock, insertBlock, readDocument, writeDocument } from './visualDocument.ts'
import { follow } from './visualFollow.ts'
import { pasteItems, removeItem, splitItem } from './visualListEdits.ts'
import {
  checkItem,
  itemValue,
  parseItem,
  toggleTask,
  withValue,
  writeItem,
  writeList,
} from './visualListSource.ts'
import {
  addColumn,
  escapeCell,
  fillCells,
  parseTable,
  removeColumn,
  setCell,
  spreadsheetCells,
  unescapeCell,
  writeTable,
} from './visualTableSource.ts'

import type { Item } from './visualListSource.ts'
import type { Table } from './visualTableSource.ts'

const items = (text: string) => {
  const block = readDocument(text).blocks[0]

  assert.equal(block?.kind, 'list', text)

  return (block as { items: Item[] }).items
}
const table = (text: string) => {
  const found = parseTable(text)

  assert.ok(found, text)

  return found as Table
}

test('list items read and write back exactly', () => {
  for (const source of [
    '- a',
    '*   two spaces',
    '- [ ] task',
    '- [X] done',
    '1) [x] one\n2) two',
    '- parent\n  - child\n\t- tab child',
    '- first\n  continued\nlazy',
    '- a\r\n  b\r\n- c',
    '-',
    '- [ ]',
    '9. ',
  ])
    assert.equal(writeList(items(source)), source, JSON.stringify(source))
  assert.equal(itemValue(items('- first\n   continued')[0] as Item), 'first\ncontinued')
})

test('Enter keeps the kind and indentation, and numbers go on', () => {
  const [task] = items('  - [x] done')

  assert.equal(writeList(splitItem([task as Item], 0, 4, '\n').items), '  - [x] done\n  - [ ] ')
  const numbered = splitItem(items('9. nine'), 0, 4, '\n').items

  assert.equal(writeList(numbered), '9. nine\n10. ')
  // At the end of a parent, its nested items stay under it.
  assert.equal(
    writeList(splitItem(items('- a\n  - child\n- b'), 0, 1, '\n').items),
    '- a\n  - child\n- \n- b',
  )
  assert.equal(writeList(splitItem(items('- onetwo'), 0, 3, '\n').items), '- one\n- two')
})

test('editing, checking and removing touch only one item', () => {
  const list = items('* [ ] a\n*   b   \n* c')
  const [a, b, c] = list as [Item, Item, Item]

  assert.equal(writeItem(checkItem(a, true)), '* [x] a')
  assert.equal(writeItem(toggleTask(a)), '* a')
  assert.equal(writeItem(toggleTask(b)), '*   [ ] b   ')
  assert.equal(writeList([a, b, withValue(c, 'new', '\n')]), '* [ ] a\n*   b   \n* new')
  assert.equal(writeList(removeItem(list, 0)), '*   b   \n* c')
  assert.equal(writeItem(withValue(parseItem({ before: '', text: '-' }) as Item, 'x', '\n')), '- x')
})

test('several pasted lines become items', () => {
  const list = items('1. one\n2. ')
  const pasted = pasteItems(list, 1, [0, 0], 'alpha\r\n\n   beta\ngamma\n', '\n')

  assert.equal(writeList(pasted?.items ?? []), '1. one\n2. alpha\n   3. beta\n4. gamma')
  const marked = pasteItems(items('- '), 0, [0, 0], '- [x] done\n- [ ] open', '\n')

  assert.equal(writeList(marked?.items ?? []), '- [x] done\n- [ ] open')
  const middle = pasteItems(items('- ab'), 0, [1, 1], 'x\ny', '\n')

  assert.equal(writeList(middle?.items ?? []), '- ax\n- yb')
  assert.equal(pasteItems(items('- a'), 0, [1, 1], 'plain words', '\n'), null)
  const appended = pasteItems(items('- a'), 0, [1, 1], ' more\n- b', '\n')

  assert.equal(writeList(appended?.items ?? []), '- a more\n- b')
  const below = pasteItems(items('- a'), 0, [1, 1], '\n- b', '\n')

  assert.equal(writeList(below?.items ?? []), '- a\n- b')
  assert.equal(writeList(pasteItems(items('- a'), 0, [1, 1], 'b\n', '\n')?.items ?? []), '- ab')
})

test('a list that cannot be a field is left alone', () => {
  assert.equal(readDocument('- - -').blocks[0]?.kind, 'other')
  assert.equal(readDocument('    - code').blocks[0]?.kind, 'other')
  assert.equal(readDocument('- a\n\n    - deeper').blocks[1]?.kind, 'list')
})

test('pipes are escaped in cells and shown unescaped', () => {
  for (const value of ['a|b', '`x | y`', 'back\\slash', 'two\\\\|pipe', '|'])
    assert.equal(unescapeCell(escapeCell(value)), value, value)
  assert.equal(escapeCell('a|b'), 'a\\|b')
  assert.equal(escapeCell('one\ntwo'), 'one two')
  const found = table('| a | `x \\| y` |\n|:--|--:|\n| 1 \\| 2 | c |')

  assert.deepEqual(found.header.cells, ['a', '`x | y`'])
  assert.deepEqual(found.rows[0]?.cells, ['1 | 2', 'c'])
})

test('untouched rows and the divider keep their source', () => {
  const source = '|a  |b|\r\n|:-:|--:|\r\n|1|  2  |\r\n| 3 | 4 |'
  const found = table(source)

  assert.equal(writeTable(found), source)
  assert.equal(
    writeTable(setCell(found, 1, 0, 'x')),
    '|a  |b|\r\n|:-:|--:|\r\n|1|  2  |\r\n| x | 4 |',
  )
  assert.equal(
    writeTable(addColumn(found, 1)),
    '| a |  | b |\r\n| :-: | --- | --: |\r\n| 1 |  | 2 |\r\n| 3 |  | 4 |',
  )
  assert.equal(writeTable(removeColumn(found, 0)).split('\r\n')[1], '| --: |')
})

test('a table without outer pipes stays a table when a cell is emptied', () => {
  const found = table('a | b\n--|--\n1 | 2')
  const written = writeTable(setCell(found, 0, 0, ''))

  assert.deepEqual(table(written).rows[0]?.cells, ['', '2'])
  assert.deepEqual(table(writeTable(setCell(found, 0, 0, '- x'))).rows[0]?.cells, ['- x', '2'])
})

test('a table that would lose or guess something is not offered as cells', () => {
  for (const source of [
    '| a | b |\n| - |\n| 1 | 2 |',
    '| a |\n| - |\n| 1 | 2 |',
    '| a | b |\n| - | - |\n# heading | x',
    '| a | b |\n| - | - |\nplain text',
    '    | a |\n    | - |',
  ])
    assert.equal(parseTable(source), null, source)
  assert.deepEqual(table('| a | b |\n| - | - |\n| 1 |').rows[0]?.cells, ['1'])
})

test('spreadsheet cells fill the table and grow it', () => {
  assert.deepEqual(spreadsheetCells('a\tb\r\n"two\nlines"\t"q""q"\n'), [
    ['a', 'b'],
    ['two lines', 'q"q'],
  ])
  assert.deepEqual(spreadsheetCells('"open\tx\t'), [['"open', 'x', '']])
  const found = fillCells(
    table('|a|\n|-|'),
    0,
    0,
    [
      ['1', '2'],
      ['3|', '4'],
    ],
    '\n',
  )

  assert.equal(writeTable(found), '| a |  |\n| - | --- |\n| 1 | 2 |\n| 3\\| | 4 |')
})

test('new blocks are separated by a blank line', () => {
  const add = (source: string, after: number | null, kind = 'bullets' as const) =>
    insertBlock(readDocument(source), kind, after).document.source

  assert.equal(add('', null), '- ')
  assert.equal(add('a\n', null), 'a\n\n- \n')
  assert.equal(add('# t\ntext\n', 0), '# t\ntext\n\n- \n')
  assert.equal(add('a\n\n\nb', 0), 'a\n\n- \n\n\nb')
  assert.equal(add('- x\n```\ny\n```', 0), '- x\n\n- \n\n```\ny\n```')
  // A code block that was never closed would swallow what comes after it.
  assert.equal(add('a\n\n```\nopen', null), 'a\n\n- \n\n```\nopen')
  const text = insertBlock(readDocument('a'), 'text', null)

  assert.equal(text.document.source, 'a')
  assert.equal(changeBlock(text.document, text.id, { text: 'b' }).source, 'a\n\nb')
})

test('an emptied block leaves the wider separator', () => {
  const read = readDocument('a\n\nb\nc\n- x\n\nz')
  const list = read.blocks.find((block) => block.kind === 'list')

  assert.equal(changeBlock(read, read.blocks[0]!.id, { text: '' }).source, '\n\nb\nc\n- x\n\nz')
  assert.equal(changeBlock(read, list!.id, { items: [] }).source, 'a\n\nb\nc\n\nz')
})

// The same seeded generator on every run.
function random(seed: number) {
  return (limit: number) => {
    seed = (seed * 48271) % 2147483647

    return seed % limit
  }
}

const PARTS = [
  'a',
  'word ',
  ' ',
  '\t',
  '\n',
  '\n\n',
  '\r\n',
  '- ',
  '- [ ] ',
  '1. ',
  '  ',
  '|',
  '| a | b |\n|---|---|\n',
  '---',
  '```',
  '~~~',
  '# ',
  '> ',
  '\\',
  '`',
  'é',
  '<b>',
]

test('random documents: reading changes nothing, and editing one block changes only it', () => {
  const next = random(2674)
  let edits = 0

  for (let run = 0; run < 4000; run++) {
    const source = Array.from({ length: next(40) }, () => PARTS[next(PARTS.length)]).join('')
    const read = readDocument(source)
    const label = JSON.stringify(source)

    assert.equal(writeDocument(read), source, label)
    for (const [index, block] of read.blocks.entries()) {
      // Each list and table rebuilds its own source from what it read.
      if (block.kind === 'list') assert.equal(writeList(block.items), block.text, label)
      if (block.kind === 'table') assert.equal(writeTable(block.table), block.text, label)
      let change
      let written = 'edited'

      if (block.kind === 'list') {
        const at = next(block.items.length)
        const edited = block.items.map((item, i) =>
          i === at ? withValue(item, 'edited', '\n') : item,
        )

        change = { items: edited }
        written = writeList(edited)
        // Every other item keeps its exact source.
        block.items.forEach((item, i) => {
          if (i !== at) assert.equal(writeItem(edited[i] as Item), writeItem(item), label)
        })
      } else if (block.kind === 'table') {
        const edited = setCell(block.table, block.table.rows.length ? 0 : -1, 0, 'edited')

        change = { table: edited }
        written = writeTable(edited)
        assert.equal(edited.divider, block.table.divider, label)
      } else change = { text: written }
      const before = read.blocks.slice(0, index).map((b) => b.before + b.text)
      const after = read.blocks.slice(index + 1).map((b) => b.before + b.text)

      assert.equal(
        changeBlock(read, block.id, change).source,
        before.join('') + block.before + written + after.join('') + read.tail,
        label,
      )
      edits += 1
    }
  }
  assert.ok(edits > 4000, String(edits))
})

test('removing a parent moves what is nested under it out to its place', () => {
  const removed = (text: string, index: number) => writeList(removeItem(items(text), index))

  assert.equal(removed('- parent\n    - one\n    - two', 0), '- one\n- two')
  assert.equal(removed('- parent\n\t- child\n\t\t- grandchild', 0), '- child\n    - grandchild')
  assert.equal(removed('- a\n    - b\n        - c\n- d', 1), '- a\n    - c\n- d')
  assert.equal(removed('- parent\n    - child\n      more', 0), '- child\n  more')
})

test('removing a parent reaches the items a blank line keeps in the next block', () => {
  const remove = (source: string, block: number, index: number) => {
    const document = readDocument(source)

    return changeBlock(document, document.blocks[block]!.id, { remove: index }).source
  }

  assert.equal(remove('- parent\n\n    - child\n\n- z', 0, 0), '- child\n\n- z')
  assert.equal(remove('- a\n- parent\n\n    - child\n- z', 0, 1), '- a\n\n- child\n- z')
  assert.equal(remove('- a\n\n- z', 0, 0), '- z')
})

test('removing the first of a nested numbered list keeps its number for the next', () => {
  const list = items('- a\n  1. b\n  2. c')

  assert.equal(writeList(removeItem(list, 1)), '- a\n  1. c')
})

test('splitting and pasting keep nested items under their parent', () => {
  // "10." is wider than "9.", so what was nested under it has to move too.
  assert.equal(
    writeList(splitItem(items('9. ab\n   - child'), 0, 1, '\n').items),
    '9. a\n10. b\n    - child',
  )
  assert.equal(
    writeList(splitItem(items('-    ab\n        - child'), 0, 1, '\n').items),
    '-    a\n-    b\n        - child',
  )
  const pasted = pasteItems(items('- a\n    - child\n- z'), 0, [1, 1], 'b\nc', '\n')

  assert.equal(writeList(pasted!.items), '- ab\n    - child\n- c\n- z')
  assert.equal(pasted!.focus, 2)
})

test('a line pasted far to the right is nested, not read as text of the one above', () => {
  const pasted = pasteItems(items('- '), 0, [0, 0], 'a\n          b\nc', '\n')

  assert.equal(writeList(pasted!.items), '- a\n  - b\n- c')
})

test('a rule typed in an item is escaped in the source and shown as typed', () => {
  const [item] = items('- a')

  for (const typed of ['--', '---', '***', '___', '\\---', 'b\n---', 'b\n===', 'b\n-']) {
    const written = withValue(item!, typed, '\n')

    assert.equal(itemValue(written), typed)
    const [read] = items(writeItem(written))

    assert.equal(itemValue(read!), typed, typed)
    assert.equal(read!.asText, undefined, typed)
  }
  assert.equal(writeItem(withValue(item!, '---', '\n')), '- \\---')
  assert.equal(writeItem(toggleTask(items('- [ ] ---')[0]!)), '- \\---')
})

test('only what Markdown reads as a block makes an item text only', () => {
  const asText = (content: string) => Boolean(items(`- ${content}`)[0]!.asText)

  for (const plain of ['#1 client', '<3 you', '|x', '---x', '=== done', '===', '<https://a.com>'])
    assert.equal(asText(plain), false, plain)
  for (const block of ['```js', '~~~', '# title', '#', '> quote', '>5', '<div>', '</p>', '<!-- x'])
    assert.equal(asText(block), true, block)
  assert.equal(items('- a | b\n  --|--')[0]!.asText, true)
  assert.equal(items('- a\n  ===')[0]!.asText, true)
})

test('a row that would read as something else keeps its outer pipe', () => {
  for (const cell of ['<3 items', '<div>', '# x', '> x', '- x', '1. x', '```']) {
    const written = writeTable(setCell(table('a | b\n--|--\n1 | 2'), 0, 0, cell))

    assert.equal(written, `a | b\n--|--\n| ${cell} | 2`)
    assert.equal(table(written).rows[0]!.cells[0], cell)
    const header = writeTable(setCell(table('a | b\n--|--\n1 | 2'), -1, 0, cell))

    assert.equal(table(header).header.cells[0], cell)
  }
})

test('a block rewritten as text holds nothing read from the old text', () => {
  const document = readDocument('- one\n- two')
  const written = changeBlock(document, document.blocks[0]!.id, { text: '- three' })

  assert.equal(written.blocks[0]!.kind, 'other')
  assert.equal(written.source, '- three')
})

test('a one-column table keeps the closing pipe on a rewritten row', () => {
  const written = writeTable(setCell(table('| a\n| -\n| 1'), 0, 0, 'b'))

  assert.equal(written, '| a\n| -\n| b |')
})

test('a line break left at the end of an item is kept', () => {
  for (const text of ['- a\n', '- a\r\n', '- a\n  b\n'])
    assert.equal(writeItem(parseItem({ before: '', text })!), text)
})

test('what had the focus is found again only when its text is in one place', () => {
  const read = (source: string) => readDocument(source).blocks
  const before = read('- milk\n- eggs\n\n| a |\n| - |\n| 1 |')
  const after = read('- bread\n- milk\n- eggs\n\n| a |\n| - |\n| 0 |\n| 1 |')

  assert.equal(follow(before, after, before[0]!.id, 'i1')!.field, 'i2')
  assert.equal(follow(before, after, before[1]!.id, 'c0.0')!.field, 'c1.0')
  assert.equal(follow(before, after, before[1]!.id, 'c-1.0')!.field, 'c-1.0')
  assert.equal(follow(before, read('- eggs\n- eggs'), before[0]!.id, 'i1'), null)
  assert.equal(follow(read('- eggs\n- eggs'), after, 0, 'i0'), null)
  assert.equal(follow(read('- a\n- '), read('- \n- a'), 0, 'i1'), null)
})
