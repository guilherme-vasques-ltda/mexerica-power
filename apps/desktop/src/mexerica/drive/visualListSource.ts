/** One line of an item after its first: what it starts with is kept, the text is editable. */
export type Line = { eol: string; indent: string; text: string }
export type Item = {
  before: string
  indent: string
  marker: string
  space: string
  box: '' | '[ ]' | '[x]' | '[X]'
  boxSpace: string
  content: string
  lines: Line[]
}

const BREAK = /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const UNSAFE = /^(?:```|~~~|[#>|<]|={3,}[ \t]*$|-{3,}[ \t]*$)/

export function columns(indent: string) {
  let width = 0

  for (const char of indent) width += char === '\t' ? 4 - (width % 4) : 1

  return width
}

const lead = (text: string) => /^[ \t]*/.exec(text)?.[0] ?? ''

/** What a line starts with, one part after the other. */
function readLine(line: string) {
  let rest = line
  const take = (part: string) => {
    rest = rest.slice(part.length)

    return part
  }
  const indent = take(lead(rest))
  const marker = take(/^(?:[-*+]|\d{1,9}[.)])(?![^ \t])/.exec(rest)?.[0] ?? '')
  const space = take(marker ? lead(rest) : '')
  const box = take(/^\[[ xX]\](?![^ \t])/.exec(rest)?.[0] ?? '') as Item['box']
  const boxSpace = take(box ? lead(rest) : '')

  return { indent, marker, space, box, boxSpace, content: rest }
}

export function parseItem({ before, text }: { before: string; text: string }): Item | null {
  const [first = '', ...rest] = text.split(/(?<=\n)/)
  const head = first.replace(/\r?\n$/, '')
  const parts = readLine(head)

  if (!parts.marker || head.includes('\r') || BREAK.test(head)) return null
  let eol = first.slice(head.length)
  const lines = rest.map((raw) => {
    const bare = raw.replace(/\r?\n$/, '')
    const indent = lead(bare)
    const line = { eol, indent, text: bare.slice(indent.length) }

    eol = raw.slice(bare.length)

    return line
  })

  // A line break left after the last line belongs to the item as an empty line.
  if (eol) lines.push({ eol, indent: '', text: '' })

  return { before, ...parts, lines }
}

export function safeItem(item: Item) {
  return !UNSAFE.test(item.content) && item.lines.every((line) => !UNSAFE.test(line.text))
}

export function writeItem(item: Item) {
  const { indent, marker, box, content } = item
  const space = item.space || (box || content ? ' ' : '')
  const boxSpace = box && content ? item.boxSpace || ' ' : item.boxSpace
  const rest = item.lines.map((line) => line.eol + line.indent + line.text).join('')

  return indent + marker + space + box + boxSpace + content + rest
}

export const writeList = (items: Item[]) =>
  items.map((item) => item.before + writeItem(item)).join('')

/** The text of an item as its field shows it. */
export const itemValue = (item: Item) =>
  [item.content, ...item.lines.map((line) => line.text)].join('\n')

export function withValue(item: Item, value: string, eol: string): Item {
  const [content = '', ...rest] = value.split(/\r?\n/)
  const hang = item.indent + ' '.repeat(item.marker.length + 1)
  const lines = rest.map((text, index) => ({
    eol: item.lines[index]?.eol ?? eol,
    indent: item.lines[index]?.indent ?? item.lines[0]?.indent ?? hang,
    text,
  }))

  return { ...item, content, lines }
}

export function toggleTask(item: Item): Item {
  return item.box
    ? { ...item, box: '', boxSpace: '' }
    : { ...item, box: '[ ]', boxSpace: ' ', space: item.space || ' ' }
}

export const checkItem = (item: Item, checked: boolean): Item => ({
  ...item,
  box: checked ? '[x]' : '[ ]',
})

function nextMarker(marker: string) {
  const number = /^(\d+)([.)])$/.exec(marker)

  return number ? String(Number(number[1]) + 1) + (number[2] ?? '.') : marker
}

/** A new empty item of the same kind and indentation as `item`. */
export function followingItem(item: Item, eol: string, content = ''): Item {
  return {
    before: eol,
    indent: item.indent,
    marker: nextMarker(item.marker),
    space: ' ',
    box: item.box ? '[ ]' : '',
    boxSpace: item.box ? ' ' : '',
    content,
    lines: [],
  }
}

/** Enter at `caret`: what is after it moves to a new item. At the end, the new item goes after the
 *  nested ones, so they keep their parent. */
export function splitItem(items: Item[], index: number, caret: number, eol: string) {
  const item = items[index]

  if (!item) return { items, focus: index }
  const value = itemValue(item)
  const tail = value.slice(caret)
  const head = withValue(item, value.slice(0, caret), eol)
  const next = withValue(followingItem(item, eol), tail, eol)
  let at = index + 1

  if (!tail)
    while (at < items.length && columns(items[at]?.indent ?? '') > columns(item.indent)) at += 1

  return {
    items: [
      ...items.slice(0, index),
      head,
      ...items.slice(index + 1, at),
      next,
      ...items.slice(at),
    ],
    focus: at,
  }
}

export function removeItem(items: Item[], index: number) {
  const next = items.filter((_, at) => at !== index)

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
    const next = followingItem(previous, eol, line.content)

    next.indent = item.indent + ' '.repeat(columns(line.indent) - base)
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

  return {
    items: [...items.slice(0, index), ...all, ...items.slice(index + 1)],
    focus: index + all.length - 1,
    caret,
  }
}

