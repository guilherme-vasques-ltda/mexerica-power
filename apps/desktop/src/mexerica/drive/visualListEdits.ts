import {
  columns,
  followingItem,
  itemValue,
  readLine,
  unescapeRule,
  withValue,
} from './visualListSource.ts'

import type { Item } from './visualListSource.ts'

/** The column the text of an item starts at. */
const textColumn = (item: Item) =>
  columns(item.indent) + item.marker.length + (item.content ? columns(item.space) : 1)

/** The first item after `index` that is not nested in it. */
function afterNested(items: Item[], index: number) {
  const width = columns(items[index]?.indent ?? '')
  let at = index + 1

  while (at < items.length && columns(items[at]?.indent ?? '') > width) at += 1

  return at
}

/** Moves an item and its continuation lines sideways. */
function shift(item: Item, by: number): Item {
  if (!by) return item
  const move = (indent: string) => ' '.repeat(Math.max(0, columns(indent) + by))
  const lines = item.lines.map((line) =>
    line.text ? { ...line, indent: move(line.indent) } : line,
  )

  return { ...item, indent: move(item.indent), lines }
}

/** Moves the items nested under another one far enough to stay nested under `parent`. */
function adopt(parent: Item, nested: Item[]) {
  const first = nested[0]
  const by = first ? Math.max(0, textColumn(parent) - columns(first.indent)) : 0

  return nested.map((item) => shift(item, by))
}

/** Enter at `caret`: what is after it moves to a new item. At the end, the new item goes after the
 *  nested ones, so they keep their parent. */
export function splitItem(items: Item[], index: number, caret: number, eol: string) {
  const item = items[index]

  if (!item) return { items, focus: index }
  const value = itemValue(item)
  const tail = value.slice(caret)
  const head = withValue(item, value.slice(0, caret), eol)
  const following = { ...followingItem(item, eol), space: item.space || ' ' }
  const next = withValue(following, tail, eol)
  const end = afterNested(items, index)
  const nested = items.slice(index + 1, end)
  const moved = tail ? [next, ...adopt(next, nested)] : [...nested, next]

  return {
    items: [...items.slice(0, index), head, ...moved, ...items.slice(end)],
    focus: tail ? index + 1 : end,
  }
}

/** The items nested under the removed one move out to its place. */
export function removeItem(items: Item[], index: number) {
  const gone = items[index]

  if (!gone) return items
  const end = afterNested(items, index)
  const by = end > index + 1 ? columns(gone.indent) - columns(items[index + 1]?.indent ?? '') : 0
  const next = [
    ...items.slice(0, index),
    ...items.slice(index + 1, end).map((item) => shift(item, by)),
    ...items.slice(end),
  ]
  const following = items[end]
  const starts = !items[index - 1] || columns(items[index - 1]?.indent ?? '') < columns(gone.indent)

  // A nested list numbered from 2 would be read as text of the item above it.
  if (
    starts &&
    end === index + 1 &&
    following &&
    columns(following.indent) === columns(gone.indent) &&
    /^\d/.test(following.marker) &&
    /^\d/.test(gone.marker)
  )
    next[index] = { ...following, marker: gone.marker }

  // The first item of a block has nothing before it.
  if (index === 0 && next[0]) next[0] = { ...next[0], before: '' }

  return next
}

/** Pasted lines become items. Returns null when the paste is plain text for the field itself. */
export function pasteItems(
  items: Item[],
  index: number,
  [start, end]: [number, number],
  pasted: string,
  eol: string,
) {
  const item = items[index]

  if (!item) return null
  const value = itemValue(item)
  const before = value.slice(0, start)
  const lines = pasted
    .split(/\r\n|\r|\n/)
    // A paste that starts with a line break, after some text, starts a new item.
    .filter((line, at) => line.trim() || (!at && before))
    .map((text) => ({ ...readLine(text), text }))
  const [first, ...rest] = lines
  const marked = Boolean(first?.marker || first?.box)

  // Plain words in one line go in the field as usual.
  if (!first || (!/[\r\n]/.test(pasted) && (value !== '' || !marked))) return null
  const base = Math.min(...lines.filter((line) => line.text).map((line) => columns(line.indent)))
  const tail = value.slice(end)
  const words = marked ? first.content : first.text
  const head = withValue(item, before + (before ? words : words.trimStart()), eol)

  if (!value && first.box) Object.assign(head, { box: first.box, boxSpace: ' ', space: ' ' })
  let previous = head
  const added = rest.map((line) => {
    const following = followingItem(previous, eol)
    const next = withValue(following, unescapeRule(line.content, following.marker), eol)

    next.indent = item.indent + ' '.repeat(columns(line.indent) - base)
    // Four columns past the text above, the line would be read as part of it.
    const deepest = textColumn(previous)

    if (columns(next.indent) > deepest + 3) next.indent = ' '.repeat(deepest)
    // A number goes on from the list's own numbering; any other marker is taken as pasted.
    const numbered = /^\d/.test(line.marker) && /^\d/.test(previous.marker)

    if (line.marker && !numbered) next.marker = line.marker
    if (line.box) Object.assign(next, { box: line.box, boxSpace: ' ' })
    previous = next

    return next
  })
  const last = added.at(-1) ?? head
  const caret = itemValue(last).length
  const joined = withValue(last, itemValue(last) + tail, eol)
  const all = added.length ? [head, ...added.slice(0, -1), joined] : [joined]
  const stop = afterNested(items, index)
  const nested = items.slice(index + 1, stop)
  // With nothing after the caret, the new items go after the nested ones, as with Enter.
  const after = !tail && added.length > 0
  const moved = after
    ? [head, ...nested, ...all.slice(1)]
    : [...all, ...(added.length ? adopt(joined, nested) : nested)]

  return {
    items: [...items.slice(0, index), ...moved, ...items.slice(stop)],
    focus: index + all.length - 1 + (after ? nested.length : 0),
    caret,
  }
}
