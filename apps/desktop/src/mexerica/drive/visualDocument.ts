import { listItems, splitBlocks } from './markdownBlocks.ts'
import { removeItem } from './visualListEdits.ts'
import { columns, parseItem, writeList } from './visualListSource.ts'
import { parseTable, writeTable } from './visualTableSource.ts'

import type { Item } from './visualListSource.ts'
import type { Table } from './visualTableSource.ts'

export type ListEntry = { item: Item; safe: boolean }
/** `touched` marks a block written by the person, whose fields are read again once left. */
export type Block = { id: number; before: string; text: string; touched?: boolean } & Shape
export type VisualDocument = { source: string; blocks: Block[]; tail: string; nextId: number }
export type Insert = 'tasks' | 'bullets' | 'table' | 'text'
export type Shape =
  | { kind: 'list'; items: Item[] }
  | { kind: 'table'; table: Table }
  | { kind: 'other'; note?: 'list' | 'table'; code?: boolean }

function shape(text: string, kind: string, afterList: boolean): Shape {
  if (kind === 'table') {
    const table = parseTable(text)

    return table ? { kind: 'table', table } : { kind: 'other', note: 'table' }
  }
  if (kind !== 'list') return { kind: 'other', code: kind === 'fence' }
  const items = listItems(text).map(parseItem)

  // A rule such as "- - -", or four spaces that make it code, is not a list.
  if (!items[0] || (columns(items[0].indent) > 3 && !afterList)) return { kind: 'other' }

  return items.every(Boolean)
    ? { kind: 'list', items: items as Item[] }
    : { kind: 'other', note: 'list' }
}

/** Reads a document again. A block keeps its id when its text is the same, so its fields stay. */
export function readDocument(source: string, previous?: VisualDocument): VisualDocument {
  const { blocks, tail } = splitBlocks(source)
  const old = previous?.blocks ?? []
  let start = 0
  let end = 0

  while (start < blocks.length && blocks[start]?.text === old[start]?.text) start += 1
  while (
    end < Math.min(blocks.length, old.length) - start &&
    blocks.at(-1 - end)?.text === old.at(-1 - end)?.text
  )
    end += 1
  let nextId = previous?.nextId ?? 0
  const read = blocks.map(({ before, text, kind }, index): Block => {
    const fromEnd = blocks.length - 1 - index
    let same = index < start ? old[index] : undefined

    if (fromEnd < end) same = old[old.length - 1 - fromEnd]
    else if (index >= start && index < old.length - end) same = old[index]
    if (same && !same.touched && same.text === text && same.before === before) return same
    const id = same?.id ?? nextId++

    return { id, before, text, ...shape(text, kind, blocks[index - 1]?.kind === 'list') }
  })

  return { source, blocks: read, tail, nextId }
}

const breaks = (text: string) => text.split('\n').length - 1
const longer = (a: string, b: string) => (breaks(b) > breaks(a) ? b : a)

/** The source of the document. A block emptied by the person leaves only its separator. */
export function writeDocument({ blocks, tail }: VisualDocument) {
  let source = ''
  let skipped = ''

  for (const block of blocks) {
    if (!block.text) {
      skipped = longer(skipped, block.before)
      continue
    }
    source += longer(block.before, skipped) + block.text
    skipped = ''
  }

  return source + tail
}

export const lineEnd = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n')

export type Change = { items: Item[] } | { remove: number } | { table: Table } | { text: string }

type ListBlock = Extract<Block, { kind: 'list' }>

/** Removes an item. What is nested under it may go on in the next blocks, after a blank line. */
function removeFrom(blocks: Block[], at: number, index: number) {
  const run: ListBlock[] = []

  for (let next = blocks[at]; next?.kind === 'list'; next = blocks[at + run.length]) run.push(next)
  const rest = removeItem(
    run.flatMap((block) => block.items),
    index,
  )
  const lists: Item[][] = []

  // The first item of each block has nothing before it.
  for (const item of rest)
    if (item.before && lists.length) lists.at(-1)!.push(item)
    else lists.push([item])
  const gone = run.length - lists.length
  const written = run.slice(gone).map((block, which) => {
    const items = lists[which]!
    const same =
      items.length === block.items.length && items.every((item, i) => item === block.items[i])

    return same ? block : { ...block, touched: true, items, text: writeList(items) }
  })

  return [...blocks.slice(0, at), ...written, ...blocks.slice(at + run.length)]
}

/** Rewrites one block; every other block, separator and the tail stay as they are. */
export function changeBlock(document: VisualDocument, id: number, change: Change): VisualDocument {
  const at = document.blocks.findIndex((block) => block.id === id)
  const removing = 'remove' in change && document.blocks[at]?.kind === 'list'
  const source = removing ? removeFrom(document.blocks, at, change.remove) : document.blocks
  const blocks = source.flatMap((block): Block[] => {
    if (block.id !== id) return [block]
    const written = { ...block, touched: true }

    // What the text holds is only known once it is read again: nothing read before is kept.
    if ('text' in change)
      return [{ id, before: block.before, text: change.text, touched: true, kind: 'other' }]
    if ('table' in change && written.kind === 'table')
      return [{ ...written, table: change.table, text: writeTable(change.table) }]
    if ('items' in change && written.kind === 'list')
      return change.items.length
        ? [{ ...written, items: change.items, text: writeList(change.items) }]
        : []

    return [block]
  })

  // A removed block leaves the wider of its two separators.
  if (blocks.length < document.blocks.length) {
    const gone = document.blocks[at]
    const next = blocks[at]

    if (next && gone)
      blocks[at] = { ...next, before: at ? longer(next.before, gone.before) : gone.before }
  }
  const next = { ...document, blocks }

  return { ...next, source: writeDocument(next) }
}

function inserted(kind: Insert, eol: string) {
  if (kind === 'tasks') return '- [ ] '
  if (kind === 'bullets') return '- '
  if (kind === 'table') return ['|     |     |', '| --- | --- |', '|     |     |'].join(eol)

  return ''
}

const unclosed = (block?: Block) => {
  const mark = block?.kind === 'other' && block.code && /^[ \t]*(`{3,}|~{3,})/.exec(block.text)?.[1]

  if (!mark) return false
  const lines = block.text.split(/\r?\n/)

  return lines.length < 2 || !(lines.at(-1) ?? '').trim().startsWith(mark)
}

/** A new block after the one with id `after`, else at the end, with a blank line on each side. A new
 *  text block stays out of the source until something is typed in it. */
export function insertBlock(document: VisualDocument, kind: Insert, after: number | null) {
  const found = document.blocks.findIndex((block) => block.id === after)
  let at = found < 0 ? document.blocks.length : found + 1

  // Anything after a code block that was never closed would be part of it.
  if (unclosed(document.blocks[at - 1])) at -= 1
  const eol = lineEnd(document.source)
  const gap = eol + eol
  const text = inserted(kind, eol)
  const id = document.nextId
  const next = document.blocks[at]
  let before = gap

  if (!at) before = document.blocks.length ? '' : document.tail
  const block: Block = { id, before, text, ...shape(text, blockKind(kind), false) }
  const blocks = [...document.blocks]

  blocks.splice(at, 0, block)
  if (next) blocks[at + 1] = { ...next, before: breaks(next.before) > 1 ? next.before : gap }
  const result = {
    ...document,
    blocks,
    tail: document.blocks.length ? document.tail : '',
    nextId: id + 1,
  }

  return { document: text ? { ...result, source: writeDocument(result) } : result, id }
}

const blockKind = (kind: Insert) => {
  if (kind === 'table') return 'table'

  return kind === 'text' ? 'other' : 'list'
}

/** Link definitions, so a block shown alone still resolves the document's reference links. */
export const linkDefinitions = (blocks: Block[]) =>
  blocks
    .filter((block) => block.kind === 'other' && !block.code)
    .flatMap((block) => block.text.match(/^ {0,3}\[[^\]^\n]+\]:[ \t]*\S[^\n]*$/gm) ?? [])
    .join('\n')
