import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

import { changeBlock, readDocument } from './visualDocument.ts'
import { pasteItems, removeItem, splitItem } from './visualListEdits.ts'
import { itemValue, toggleTask, withValue } from './visualListSource.ts'
import { addColumn, addRow, removeColumn, removeRow, setCell } from './visualTableSource.ts'

import type { Change, VisualDocument } from './visualDocument.ts'

/** The Markdown parser the preview uses, which comes with `streamdown`. */
const fromStreamdown = createRequire(import.meta.resolve('streamdown'))
const load = async (name: string) =>
  (await import(pathToFileURL(fromStreamdown.resolve(name)).href)) as { default: unknown }
const [{ unified }, parse, gfm] = await Promise.all([
  import(pathToFileURL(fromStreamdown.resolve('unified')).href) as Promise<{
    unified: () => Processor
  }>,
  load('remark-parse'),
  load('remark-gfm'),
])

type Processor = { use: (plugin: unknown) => Processor; parse: (text: string) => Node }
type Node = { type: string; checked?: boolean | null; children?: Node[]; position?: unknown }

const parser = unified().use(parse.default).use(gfm.default)
const meaning = (nodes: Node[]) =>
  JSON.stringify(nodes, (key, value: unknown) =>
    key === 'position' || key === 'spread' ? undefined : value,
  )

type Entry = { depth: number; checked: boolean | null; text: string }

/** Every list item in order, and everything that is not a list. */
function read(source: string) {
  const entries: Entry[] = []
  const tables: string[][][] = []
  const others: Node[] = []

  function list(node: Node, depth: number) {
    for (const item of node.children ?? []) {
      const own = item.children?.filter((child) => child.type !== 'list') ?? []

      entries.push({ depth, checked: item.checked ?? null, text: meaning(own) })
      for (const child of item.children ?? []) if (child.type === 'list') list(child, depth + 1)
    }
  }

  for (const node of parser.parse(source).children ?? []) {
    if (node.type === 'list') list(node, 0)
    else if (node.type === 'table')
      tables.push(
        (node.children ?? []).map((row) =>
          (row.children ?? []).map((cell) => meaning(cell.children ?? [])),
        ),
      )
    else others.push(node)
  }

  return { entries, tables, others: meaning(others) }
}

/** How one line of words reads in an item, with or without a checkbox. */
function words(text: string, checked: boolean | null) {
  const item = parser.parse(`- ${checked === null ? '' : '[ ] '}${text}`).children![0]!

  return meaning(item.children![0]!.children!)
}

function random(seed: number) {
  let state = seed

  return (below: number) => {
    state = (state + 0x6d_2b_79_f5) | 0
    let mix = Math.imul(state ^ (state >>> 15), 1 | state)

    mix = (mix + Math.imul(mix ^ (mix >>> 7), 61 | mix)) ^ mix

    return ((mix ^ (mix >>> 14)) >>> 0) % below
  }
}

type Pick = ReturnType<typeof random>
const WORDS = ['pay', 'call Ana', '#1 client', '<3 you', '**now**', '`a|b`', '>= 2 days', 'x | y']
// ">= 2 days" at the start of an item is a quote, so it only goes after other words.
const phrase = (pick: Pick) => `${WORDS[pick(6)]!} ${WORDS[pick(WORDS.length)]!}`

/** A nested list, indented by the text column, by four spaces or by tabs. */
function list(pick: Pick) {
  const style = pick(3)
  const lines: string[] = []
  const columns: number[] = []
  const numbers: number[] = []
  const ordered: boolean[] = []
  let depth = 0

  for (let count = 2 + pick(6), at = 0; at < count; at++) {
    if (at) depth = Math.max(0, Math.min(3, depth + pick(3) - 1))
    columns.length = depth + 1
    numbers.length = depth + 1
    ordered[depth] = numbers[depth] === undefined ? pick(4) === 0 : ordered[depth]!
    numbers[depth] = (numbers[depth] ?? 0) + 1
    const marker = ordered[depth] ? `${String(numbers[depth])}.` : '-'
    const before = depth ? columns[depth - 1]! : 0
    let indent = ' '.repeat(before)

    if (style === 1) indent = '    '.repeat(depth)
    if (style === 2) indent = '\t'.repeat(depth)
    columns[depth] = (style === 0 ? before : depth * 4) + marker.length + 1
    const box = pick(3) === 0 ? `[${pick(2) ? 'x' : ' '}] ` : ''

    lines.push(`${indent}${marker} ${box}${phrase(pick)}`)
    if (pick(5) === 0) lines.push(`${' '.repeat(columns[depth]!)}${phrase(pick)}`)
  }

  return lines.join('\n')
}

function table(pick: Pick) {
  const width = 2 + pick(2)
  const outer = pick(2) === 0
  const row = (cells: string[]) => (outer ? `| ${cells.join(' | ')} |` : cells.join(' | '))
  const cells = () => Array.from({ length: width }, () => `w${String(pick(90))}`)

  return [row(cells()), row(cells().map(() => '---')), ...[cells(), cells()].map(row)].join('\n')
}

function documentOf(pick: Pick) {
  const parts = ['# Title', list(pick), 'Some text.', table(pick), list(pick), 'The end.']

  return parts.join('\n\n') + (pick(2) ? '\n' : '')
}

type Step = { id: number; change: Change; expected: ReturnType<typeof read> }

function listStep(pick: Pick, before: ReturnType<typeof read>, document: VisualDocument): Step {
  const lists = document.blocks.filter((block) => block.kind === 'list')
  const block = lists[pick(lists.length)]!
  const { items } = block
  const offset = lists
    .slice(0, lists.indexOf(block))
    .reduce((sum, other) => sum + other.items.length, 0)
  const index = pick(items.length)
  const at = offset + index
  const entries = before.entries.map((entry) => ({ ...entry }))
  const entry = entries[at]!
  let end = index + 1

  while (end < items.length && entries[offset + end]!.depth > entry.depth) end += 1
  const item = items[index]!
  const typed = phrase(pick)
  const value = itemValue(item)
  const next = { depth: entry.depth, checked: entry.checked === null ? null : false }
  const done = (changed: typeof items): Step => ({
    id: block.id,
    change: { items: changed },
    expected: { ...before, entries },
  })
  const action = pick(6)

  if (action === 0) {
    entry.text = words(typed, entry.checked)

    return done(items.with(index, withValue(item, typed, '\n')))
  }
  if (action === 1) {
    // Enter at the end, then type in the new item.
    const split = splitItem(items, index, value.length, '\n')

    entries.splice(offset + end, 0, { ...next, text: words(typed, next.checked) })

    return done(split.items.with(split.focus, withValue(split.items[split.focus]!, typed, '\n')))
  }
  if (action === 2 && value.trim().includes(' ') && !value.includes('\n')) {
    const caret = value.indexOf(' ') + 1

    entry.text = words(value.slice(0, caret), entry.checked)
    entries.splice(at + 1, 0, { ...next, text: words(value.slice(caret), next.checked) })

    return done(splitItem(items, index, caret, '\n').items)
  }
  if (action === 3) {
    for (let child = offset + index + 1; child < offset + end; child++) entries[child]!.depth -= 1
    entries.splice(at, 1)

    return done(removeItem(items, index))
  }
  if (action === 4) {
    entry.checked = entry.checked === null ? false : null
    // ">= 2 days" is a quote again without the checkbox.
    if (entry.checked === null) entry.text = words(value, null)

    return done(items.with(index, toggleTask(item)))
  }
  // A paste of two lines at the end of the item.
  entry.text = words(`${value} more`, entry.checked)
  entries.splice(offset + end, 0, { ...next, text: words(typed, next.checked) })
  const pasted = pasteItems(items, index, [value.length, value.length], ` more\n${typed}`, '\n')

  return done(pasted!.items)
}

function tableStep(pick: Pick, before: ReturnType<typeof read>, document: VisualDocument): Step {
  const block = document.blocks.find((item) => item.kind === 'table')!
  const grid = before.tables[0]!.map((row) => [...row])
  const width = grid[0]!.length
  const row = pick(grid.length) - 1
  const column = pick(width)
  const action = pick(5)
  let changed = block.table

  if (action === 0) {
    const typed = phrase(pick)

    changed = setCell(changed, row, column, typed)
    // A pipe typed in a cell is text of that cell, and a cell holds no blocks.
    const alone = parser.parse(`| ${typed.replaceAll('|', '\\|')} |\n| - |`).children![0]!

    grid[row + 1]![column] = meaning(alone.children![0]!.children![0]!.children!)
  } else if (action === 1) {
    changed = addRow(changed, row + 1, '\n')
    grid.splice(
      row + 2,
      0,
      Array.from({ length: width }, () => '[]'),
    )
  } else if (action === 2 && row >= 0) {
    changed = removeRow(changed, row)
    grid.splice(row + 1, 1)
  } else if (action === 3) {
    changed = addColumn(changed, column)
    for (const line of grid) line.splice(column, 0, '[]')
  } else if (width > 1) {
    changed = removeColumn(changed, column)
    for (const line of grid) line.splice(column, 1)
  }

  return { id: block.id, change: { table: changed }, expected: { ...before, tables: [grid] } }
}

test('random actions on nested documents change the meaning of what was acted on only', () => {
  let ran = 0

  for (let seed = 1; seed <= 600; seed++) {
    const pick = random(seed)
    let source = documentOf(pick)

    for (let turn = 0; turn < 4; turn++) {
      const before = read(source)
      const document = readDocument(source)

      // An item that starts like a block has no fields: the actions below do not reach it.
      if (
        document.blocks.some((block) => block.kind === 'list' && block.items.some((i) => i.asText))
      )
        break
      const lists = document.blocks.flatMap((block) => (block.kind === 'list' ? block.items : []))

      if (lists.length !== before.entries.length || !before.tables.length) {
        assert.equal(turn, 0, `seed ${String(seed)}: ${JSON.stringify(source)}`)
        break
      }
      const hasTable = document.blocks.some((block) => block.kind === 'table')

      if (!lists.length || !hasTable) break
      const step = (pick(3) ? listStep : tableStep)(pick, before, document)
      const written = changeBlock(document, step.id, step.change).source

      assert.deepEqual(
        read(written),
        step.expected,
        `seed ${String(seed)}: ${JSON.stringify(source)} -> ${JSON.stringify(written)}`,
      )
      source = written
      ran += 1
    }
  }
  // A document that stops being readable cell by cell would end the run early without this.
  assert.ok(ran > 1800, String(ran))
})
