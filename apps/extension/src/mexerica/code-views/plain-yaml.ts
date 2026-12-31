import type { DataNode } from '../../../../../packages/code-detect/src/nodes'

const ENTRY = /^("(?:[^"\\])*"|'[^']*'|[^\s"'[\]{}&*!|>%@`,?:#-][^:#]*?)\s*:(?:\s+(.*))?$/
const LIST = /^\[([^[\]{}"'#:&*!]*)\]$/
const COMMENT = /(?:^|\s)#.*$/
const MAX_DEPTH = 100

type Line = { indent: number; text: string }

const bare = (text: string): DataNode => ({ kind: 'value', text, bare: true })
const isItem = (text: string) => text === '-' || text.startsWith('- ')
const fail = (): never => {
  throw new Error('Not plain YAML')
}

function readLines(source: string): Line[] {
  const lines: Line[] = []

  for (const raw of source.split('\n')) {
    const text = raw.trim()

    if (!text || text.startsWith('#') || (text === '---' && lines.length === 0)) continue
    const indent = /^ */.exec(raw)?.[0].length ?? 0

    if (raw[indent] === '\t' || text === '---' || text === '...') fail()
    lines.push({ indent, text })
  }

  return lines
}

/** One value of one line. */
function readValue(written: string): DataNode {
  const text = written.trim()
  const first = text.charAt(0)

  if (!first) return bare('')
  if (first === '"' || first === "'") {
    const inside = text.slice(1, -1)

    if (text.length < 2 || text.at(-1) !== first || inside.includes(first)) fail()
    if (first === '"' && inside.includes('\\')) fail()

    return { kind: 'value', text: inside }
  }
  if (text === '{}') return { kind: 'group', entries: [] }
  if (first === '[') {
    const inside = LIST.exec(text)?.[1] ?? fail()

    return {
      kind: 'list',
      items: inside.trim() ? inside.split(',').map((item) => bare(item.trim())) : [],
    }
  }
  if ('|>&*!%@`{}],?'.includes(first) || text.includes(': ') || text.endsWith(':')) fail()

  return bare(text)
}

/** The plain part of YAML: names, lists and values of one line, as written. Null leaves it as code. */
export function parsePlainYaml(source: string): DataNode | null {
  try {
    const lines = readLines(source)
    let at = 0

    const block = (depth: number): DataNode => {
      const first = lines[at] ?? fail()
      const { indent } = first
      const here = () => (lines[at]?.indent === indent ? lines[at] : undefined)
      // A deeper line belongs to a value of several lines.
      const end = (node: DataNode) => ((lines[at]?.indent ?? 0) > indent ? fail() : node)

      if (depth > MAX_DEPTH) fail()
      if (isItem(first.text)) {
        const items: DataNode[] = []

        for (let line = here(); line && isItem(line.text); line = here())
          items.push(item(line, depth))

        return end({ kind: 'list', items })
      }
      const entries: [string, DataNode][] = []

      for (let line = here(); line; line = here()) {
        const [, written = '', value = ''] = ENTRY.exec(line.text) ?? fail()
        const name = readValue(written)
        const rest = value.replace(COMMENT, '')

        at++
        entries.push([
          name.kind === 'value' ? name.text : fail(),
          rest ? readValue(rest) : nested(indent, depth),
        ])
      }

      return end({ kind: 'group', entries })
    }
    // What comes under a name: a deeper block, a list at the name's own column, or nothing.
    const nested = (indent: number, depth: number): DataNode => {
      const next = lines[at]

      return next && (next.indent > indent || (next.indent === indent && isItem(next.text)))
        ? block(depth + 1)
        : bare('')
    }
    const item = (line: Line, depth: number): DataNode => {
      const after = line.text.slice(1)
      const text = after.trim()

      if (!text) {
        at++

        return (lines[at]?.indent ?? 0) > line.indent ? block(depth + 1) : bare('')
      }
      if (isItem(text) || ENTRY.test(text)) {
        lines[at] = { indent: line.indent + 1 + after.length - after.trimStart().length, text }

        return block(depth + 1)
      }
      at++

      return readValue(text.replace(COMMENT, ''))
    }
    const node = block(0)

    return at === lines.length && node.kind !== 'value' ? node : null
  } catch {
    return null
  }
}
