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
  /** Set on reading only, so a field being typed in stays until its block is read again. */
  asText?: true
}

const BREAK = /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
// A fence, a heading or a quote; then an HTML tag or comment.
const OPENS_BLOCK = /^(?:```[^`]*$|~~~|#{1,6}(?:[ \t]|$)|>)/
const OPENS_HTML = /^<(?:[!?]|\/?[a-z][a-z\d-]*(?:[ \t/>]|$))/i
// Under a line of text, this makes it a heading.
const UNDERLINE = /^(?:=+|-+)[ \t]*$/

const opensBlock = (text: string) =>
  OPENS_BLOCK.test(text) || OPENS_HTML.test(text) || BREAK.test(text)

/** The line under a table's header, such as "--|--". */
function isDivider(text: string) {
  const cells = text.trim().replace(/^\|/, '').replace(/\|$/, '').split('|')

  return /[|:]/.test(text) && cells.every((cell) => /^:?-+:?$/.test(cell.trim()))
}

export function columns(indent: string) {
  let width = 0

  for (const char of indent) width += char === '\t' ? 4 - (width % 4) : 1

  return width
}

const lead = (text: string) => /^[ \t]*/.exec(text)?.[0] ?? ''

/** What a line starts with, one part after the other. */
export function readLine(line: string) {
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

  const item: Item = { before, ...parts, lines }

  return safeItem(item) ? item : { ...item, asText: true }
}

export function safeItem(item: Item) {
  return (
    !opensBlock(item.content) &&
    item.lines.every(({ text }) => !opensBlock(text) && !UNDERLINE.test(text) && !isDivider(text))
  )
}

// Typed text that would be read as a rule or an underline is written with a backslash before it.
function isRule(text: string, marker?: string) {
  const bare = text.replace(/^\\+/, '')

  return BREAK.test(bare) || (marker ? BREAK.test(`${marker} ${bare}`) : UNDERLINE.test(bare))
}

const escapeRule = (text: string, marker?: string) => (isRule(text, marker) ? `\\${text}` : text)

export const unescapeRule = (text: string, marker?: string) =>
  text.startsWith('\\') && isRule(text, marker) ? text.slice(1) : text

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
  [
    unescapeRule(item.content, item.marker),
    ...item.lines.map((line) => unescapeRule(line.text)),
  ].join('\n')

export function withValue(item: Item, value: string, eol: string): Item {
  const [content = '', ...rest] = value.split(/\r?\n/)
  const hang = item.indent + ' '.repeat(item.marker.length + 1)
  const lines = rest.map((text, index) => ({
    eol: item.lines[index]?.eol ?? eol,
    indent: item.lines[index]?.indent ?? item.lines[0]?.indent ?? hang,
    text: escapeRule(text),
  }))

  return { ...item, content: escapeRule(content, item.marker), lines }
}

export function toggleTask(item: Item): Item {
  const content = escapeRule(unescapeRule(item.content, item.marker), item.marker)

  return item.box
    ? { ...item, content, box: '', boxSpace: '' }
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
