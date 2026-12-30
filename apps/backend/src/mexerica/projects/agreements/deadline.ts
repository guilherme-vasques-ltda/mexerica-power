// A deadline must be a single, standalone declaration in the saved text. Quoted
// examples, code blocks and unsupported formats are never accepted as proof.
import { marked } from 'marked'

const DECLARATION = /^Deadline: (\S+)\s*$/u
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/u

export function exactInstant(value: string): number | null {
  if (!INSTANT.test(value) || value.endsWith('-00:00')) return null
  if (!value.endsWith('Z')) {
    const offsetHour = Number(value.slice(-5, -3))
    const offsetMinute = Number(value.slice(-2))

    if (offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute !== 0))
      return null
  }
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(5, 7))
  const day = Number(value.slice(8, 10))
  const hour = Number(value.slice(11, 13))
  const minute = Number(value.slice(14, 16))
  const second = value[16] === ':' ? Number(value.slice(17, 19)) : 0
  const date = new Date(0)

  date.setUTCFullYear(year, month - 1, day)
  date.setUTCHours(0, 0, 0, 0)
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  )
    return null
  const instant = Date.parse(value)

  return Number.isFinite(instant) ? instant : null
}

export function deadline(text: string) {
  let line = 1
  let found: { instant: number; value: string; line: number } | undefined

  for (const token of marked.lexer(text)) {
    const start = line

    line += token.raw.split('\n').length - 1
    if (token.type !== 'paragraph' || !/^[ \t]*deadline[ \t]*:/imu.test(token.raw)) continue
    const value = DECLARATION.exec(token.raw)?.[1]
    const instant = value ? exactInstant(value) : null

    if (found || !value || instant === null) return undefined
    found = { instant, value, line: start }
  }

  return found
}
