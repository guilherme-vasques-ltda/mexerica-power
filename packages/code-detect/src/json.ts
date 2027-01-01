export type JsonScan = {
  /** Where the value ends, or where reading stopped. */
  end: number
  status: 'ok' | 'invalid' | 'unfinished'
  keys: number
}

const SPACE = /[ \t\r\n]/
const SCALAR = /[-+.\w]/
const SCALAR_VALUE = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?)$/
const MAX_DEPTH = 500

function skipSpace(text: string, at: number): number {
  while (at < text.length && SPACE.test(text.charAt(at))) at++

  return at
}

/** The index after the closing quote, -1 when the text ends first, -2 when it is not a JSON string. */
function stringEnd(text: string, start: number): number {
  for (let i = start + 1; i < text.length; i++) {
    const char = text.charAt(i)

    if (char === '"') return i + 1
    if (char < ' ') return -2
    if (char === '\\') {
      i++
      if (i < text.length && !'"\\/bfnrtu'.includes(text.charAt(i))) return -2
    }
  }

  return -1
}

/** Reads one strict JSON object or array from `start`, in one pass and without building it. */
export function scanJson(text: string, start: number): JsonScan {
  const open: string[] = []
  let keys = 0
  let at = start
  let expect: 'value' | 'key' | 'next' = 'value'
  // Right after an opening bracket, the matching close is allowed.
  let fresh = false
  const stop = (status: JsonScan['status'], end = at): JsonScan => ({ status, end, keys })

  for (;;) {
    at = skipSpace(text, at)
    if (at >= text.length) return stop('unfinished')
    const char = text.charAt(at)

    if ((char === '}' || char === ']') && (expect === 'next' || fresh)) {
      if (open.pop() !== char) return stop('invalid')
      at++
      if (open.length === 0) return stop('ok')
      expect = 'next'
      fresh = false
    } else if (expect === 'next') {
      if (char !== ',') return stop('invalid')
      at++
      expect = open.at(-1) === '}' ? 'key' : 'value'
    } else if (expect === 'key') {
      const end = char === '"' ? stringEnd(text, at) : -2

      if (end < 0) return stop(end === -1 ? 'unfinished' : 'invalid')
      at = skipSpace(text, end)
      if (at >= text.length) return stop('unfinished')
      if (text.charAt(at) !== ':') return stop('invalid')
      at++
      keys++
      expect = 'value'
      fresh = false
    } else if (char === '{' || char === '[') {
      if (open.length >= MAX_DEPTH) return stop('invalid')
      open.push(char === '{' ? '}' : ']')
      at++
      expect = char === '{' ? 'key' : 'value'
      fresh = true
    } else if (char === '"') {
      const end = stringEnd(text, at)

      if (end < 0) return stop(end === -1 ? 'unfinished' : 'invalid')
      at = end
      expect = 'next'
      fresh = false
    } else {
      let end = at

      while (end < text.length && SCALAR.test(text.charAt(end))) end++
      if (end === text.length) return stop('unfinished')
      if (!SCALAR_VALUE.test(text.slice(at, end))) return stop('invalid')
      at = end
      expect = 'next'
      fresh = false
    }
  }
}

const SHORT_LIST = 72

/** A list of plain values that fits on one line, such as `[0.1, 0.8]`; undefined otherwise. */
function shortList(text: string, start: number): { shown: string; end: number } | undefined {
  let shown = '['

  for (let i = start + 1; i < text.length && shown.length < SHORT_LIST; i++) {
    const char = text.charAt(i)

    if (char === '{' || char === '[') return
    if (char === ']') return { shown: shown + ']', end: i + 1 }
    if (char === '"') {
      const end = stringEnd(text, i)

      if (end < 0) return
      shown += text.slice(i, end)
      i = end - 1
    } else if (char === ',') shown += ', '
    else if (!SPACE.test(char)) shown += char
  }

  return
}

/** Indents JSON by moving only the space between values: numbers, order, repeated keys and escapes stay. */
export function indentJson(text: string): string {
  const out: string[] = []
  let depth = 0
  const line = () => out.push('\n' + '  '.repeat(depth))

  for (let i = 0; i < text.length; i++) {
    const char = text.charAt(i)

    if (char === '"') {
      const end = stringEnd(text, i)

      if (end < 0) return text
      out.push(text.slice(i, end))
      i = end - 1
    } else if (char === '{' || char === '[') {
      const after = skipSpace(text, i + 1)
      const list = char === '[' ? shortList(text, i) : undefined

      if (text.charAt(after) === (char === '{' ? '}' : ']')) {
        out.push(char, text.charAt(after))
        i = after
      } else if (list) {
        out.push(list.shown)
        i = list.end - 1
      } else {
        out.push(char)
        depth++
        line()
      }
    } else if (char === '}' || char === ']') {
      depth--
      line()
      out.push(char)
    } else if (char === ',') {
      out.push(char)
      line()
    } else if (char === ':') out.push(': ')
    else if (!SPACE.test(char)) out.push(char)
    else if (depth === 0 && char === '\n') out.push(char)
  }

  return out.join('')
}
