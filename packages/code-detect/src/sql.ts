import type { LineScan } from './blocks.ts'

const MAX_STATEMENT = 50_000
const NAME = String.raw`[\w."\`\[\]]+`
const START =
  /^(?:select|with|insert\s+into|update|delete\s+from|create|alter\s+table|drop\s+table)\b/i
const CLAUSE =
  /^\s*(?:select|from|where|(?:left|right|inner|outer|full|cross)\b.*\bjoin|join|on|and|or|group\s+by|order\s+by|having|limit|offset|union|values|set|returning|as|case|when|else|end|--|[()])/i
const BREAK =
  /\s+(?=(?:from|where|(?:(?:left|right|inner|full|cross)\s+)?(?:outer\s+)?join|group\s+by|order\s+by|having|limit|union(?:\s+all)?|values|set|returning)\b)/iy
const ITEM = new RegExp(
  String.raw`^\s*(?:distinct\s+)?(?:\*|${NAME}(?:\.\*)?(?:\(\))?(?:\s*[-+*/|]+\s*${NAME})*)(?:\s+as\s+${NAME})?\s*$`,
  'i',
)
const AFTER_TABLE = new RegExp(
  String.raw`^(?:${NAME}|\(\))(?:\s+(?:as\s+)?(?!where|join|on)\w+)?\s*(?:$|;|,|\b(?:where|join|left|right|inner|full|cross|group|order|having|limit|union)\b)`,
  'i',
)
const OTHERS = [
  String.raw`^insert\s+into\s+${NAME}\s*(?:\(\))?\s*(?:values\s*\(|select\b|default\s+values)`,
  String.raw`^update\s+${NAME}\s+set\s+${NAME}\s*=`,
  String.raw`^delete\s+from\s+${NAME}\s*(?:;|where\s+${NAME}\s*(?:=|<|>|!=|in\b|like\b|is\b))`,
  String.raw`^create\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+|unique\s+)*(?:table|index|view)\s+(?:if\s+not\s+exists\s+)?${NAME}\s*(?:\(|as\b|on\s+${NAME}\s*\()`,
  String.raw`^alter\s+table\s+${NAME}\s+(?:add|drop|rename|alter|modify)\s+\w+`,
  String.raw`^drop\s+table\s+(?:if\s+exists\s+)?${NAME}\s*;`,
].map((source) => new RegExp(source, 'i'))

/** The statement without strings, comments and what is inside parentheses. */
function outline(sql: string): string {
  let out = ''
  let depth = 0

  for (let i = 0; i < sql.length; i++) {
    const char = sql.charAt(i)

    if (char === "'") {
      const end = sql.indexOf("'", i + 1)

      if (end < 0) return ''
      if (depth === 0) out += '0'
      i = end
    } else if (sql.startsWith('--', i)) {
      const end = sql.indexOf('\n', i)

      i = end < 0 ? sql.length : end - 1
    } else if (char === '(') {
      if (depth++ === 0) out += '('
    } else if (char === ')') {
      if (--depth === 0) out += ')'
      if (depth < 0) return ''
    } else if (depth === 0) out += char
  }

  return depth === 0 ? out.replace(/\s+/g, ' ').trim() : ''
}

function isStatement(sql: string): boolean {
  if (sql.length > MAX_STATEMENT) return false
  let flat = outline(sql)

  if (OTHERS.some((shape) => shape.test(flat))) return true
  flat = flat.replace(/^with (?:recursive )?\w+ ?(?:\(\) ?)?as \(\)(?: ?, ?\w+ as \(\))* ?/i, '')
  const parts = /^(SELECT|select) (.+?) from (.+)$/i.exec(flat)

  // A sentence starts with "Select"; a query is all in capitals or all in small letters.
  if (!parts || !/^(?:SELECT|select)$/.test(parts[1] ?? '')) return false
  const [, , list = '', tables = ''] = parts

  return (
    list.split(',').every((item) => ITEM.test(item)) &&
    AFTER_TABLE.test(tables) &&
    /[*,(.]|;$|[=<>]/.test(list + tables)
  )
}

/** How many lines from `from` are one SQL statement, if any. */
export function sqlLines(lines: string[], from: number): LineScan {
  if (!START.test(lines[from] ?? '')) return { count: 0, next: from + 1 }
  let end = from
  let depth = 0

  for (; end < lines.length; end++) {
    const line = lines[end] ?? ''
    const before = lines[end - 1] ?? ''

    if (!line.trim()) break
    if (end > from && depth <= 0 && !/^\s/.test(line) && !CLAUSE.test(line)) {
      if (!/(?:[,(=]|\b(?:select|from|where|set|values|by))\s*$/i.test(before)) break
    }
    for (const char of line) depth += char === '(' ? 1 : char === ')' ? -1 : 0
    if (depth <= 0 && /;\s*$/.test(line)) {
      end++
      break
    }
  }

  const sure = isStatement(lines.slice(from, end).join('\n'))

  return { count: sure ? end - from : 0, next: Math.max(end, from + 1) }
}

/** Starts a line at each main clause, outside strings, names in quotes and parentheses. */
export function breakSql(sql: string): string {
  if (sql.includes('\n') || sql.includes('--') || sql.includes('/*')) return sql
  let out = ''
  let depth = 0

  for (let i = 0; i < sql.length; i++) {
    const char = sql.charAt(i)

    if (char === "'" || char === '"' || char === '`') {
      const end = sql.indexOf(char, i + 1)

      if (end < 0) return sql
      out += sql.slice(i, end + 1)
      i = end
      continue
    }
    if (char === '(') depth++
    if (char === ')') depth--
    BREAK.lastIndex = i
    const space = depth === 0 && char === ' ' ? BREAK.exec(sql) : null

    if (space) {
      out += '\n'
      i += space[0].length - 1
    } else out += char
  }

  return out
}
