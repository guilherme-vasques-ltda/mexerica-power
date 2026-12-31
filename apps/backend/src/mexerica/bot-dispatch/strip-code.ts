import { getDefaults, Lexer, Tokenizer } from 'marked'

import type { Token, Tokens } from 'marked'

export const MAX_PARSE_INPUT_CHARS = 32_768
export const MEXERICA_DISPATCH_MARKER = '<!-- mexerica:bot-dispatch -->'
export const MEXERICA_DISPATCH_MARKER_PREFIX = '<!-- mexerica:bot-dispatch'

const HTML_CODE_TAG_PATTERN = /^<\/?(code|pre)\b/i
const CONFIRMATION_TEXT_PREFIX = 'Mexerica acionou '
const MAX_PARSE_MS = 300

type WalkState = {
  htmlCodeDepth: number
}

function stripHtmlComments(raw: string): string {
  let out = ''
  let pos = 0

  while (pos < raw.length) {
    const start = raw.indexOf('<!--', pos)

    if (start === -1) return out + raw.slice(pos)
    out += `${raw.slice(pos, start)} `
    const end = raw.indexOf('-->', start + 4)

    if (end === -1) return out
    pos = end + 3
  }

  return out
}

function isQuotedMexericaDispatchBlock(token: Tokens.Blockquote): boolean {
  const raw = token.raw

  return raw.includes(MEXERICA_DISPATCH_MARKER_PREFIX) || raw.includes('mexerica://thread/')
}

function collectHtmlToken(raw: string, out: string[], state: WalkState): void {
  const withoutComments = stripHtmlComments(raw)
  let cursor = 0

  while (cursor < withoutComments.length) {
    const start = withoutComments.indexOf('<', cursor)

    if (start === -1) {
      if (state.htmlCodeDepth === 0) out.push(withoutComments.slice(cursor))
      break
    }
    const end = withoutComments.indexOf('>', start + 1)

    if (end === -1) {
      if (state.htmlCodeDepth === 0) out.push(withoutComments.slice(cursor))
      break
    }
    if (start > cursor && state.htmlCodeDepth === 0) {
      out.push(withoutComments.slice(cursor, start))
    }
    const tag = withoutComments.slice(start, end + 1)

    if (HTML_CODE_TAG_PATTERN.test(tag)) {
      if (tag.startsWith('</')) {
        state.htmlCodeDepth = Math.max(0, state.htmlCodeDepth - 1)
      } else if (!tag.endsWith('/>')) {
        state.htmlCodeDepth += 1
      }
    }
    out.push(' ')
    cursor = end + 1
  }
  out.push(' ')
}

function collectTableCellText(
  cells: readonly Tokens.TableCell[],
  out: string[],
  state: WalkState,
): void {
  for (const cell of cells) {
    if (cell.tokens.length) collectNonCodeTokens(cell.tokens, out, state)
    else if (cell.text && state.htmlCodeDepth === 0) out.push(cell.text)
    out.push(' ')
  }
}

function collectTableText(table: Tokens.Table, out: string[], state: WalkState): void {
  collectTableCellText(table.header, out, state)
  for (const row of table.rows) collectTableCellText(row, out, state)
}

function collectListText(token: Tokens.List, out: string[], state: WalkState): void {
  for (const item of token.items) {
    if (item.tokens.length) collectNonCodeTokens(item.tokens, out, state)
    else if (item.text && state.htmlCodeDepth === 0) out.push(item.text)
    out.push('\n')
  }
}

function collectContainerTokens(token: Token, out: string[], state: WalkState): boolean {
  if ('tokens' in token && Array.isArray(token.tokens) && token.tokens.length > 0) {
    collectNonCodeTokens(token.tokens, out, state)

    return true
  }

  return false
}

function collectLeafToken(token: Token, out: string[], state: WalkState): void {
  if (state.htmlCodeDepth > 0) {
    out.push(' ')

    return
  }
  if ((token.type === 'text' || token.type === 'escape') && 'text' in token) {
    if (typeof token.text === 'string') out.push(token.text)

    return
  }
  if (token.type === 'space' || token.type === 'br') out.push('\n')
}

function collectSingleToken(token: Token, out: string[], state: WalkState): void {
  if (token.type === 'html') {
    collectHtmlToken(token.raw, out, state)

    return
  }
  if (token.type === 'code' || token.type === 'codespan') {
    out.push(' ')

    return
  }
  if (token.type === 'blockquote') {
    const bq = token as Tokens.Blockquote

    if (!isQuotedMexericaDispatchBlock(bq)) collectNonCodeTokens(bq.tokens, out, state)
    out.push('\n')

    return
  }
  if (token.type === 'list') {
    collectListText(token as Tokens.List, out, state)

    return
  }
  if (token.type === 'table') {
    collectTableText(token as Tokens.Table, out, state)

    return
  }
  if (collectContainerTokens(token, out, state)) {
    if (token.type === 'paragraph' || token.type === 'heading') out.push('\n')

    return
  }
  collectLeafToken(token, out, state)
}

function collectNonCodeTokens(tokens: readonly Token[], out: string[], state: WalkState): void {
  for (const token of tokens) collectSingleToken(token, out, state)
}

/** Gives up past its time. The lexer asks for `space` before each block and `escape` before each
 * piece of text, so every step of a reading passes through one of them. */
class TimedTokenizer extends Tokenizer {
  readonly #end = performance.now() + MAX_PARSE_MS

  #check() {
    if (performance.now() > this.#end) throw new Error('Markdown took too long to read')
  }

  override space(src: string) {
    this.#check()

    return super.space(src)
  }

  override escape(src: string) {
    this.#check()

    return super.escape(src)
  }
}

/** Reads the start of a message as Markdown, or nothing when it is too tangled to read quickly. */
export function lexBounded(text: string): Token[] {
  try {
    return new Lexer({ ...getDefaults(), tokenizer: new TimedTokenizer() }).lex(
      text.slice(0, MAX_PARSE_INPUT_CHARS),
    )
  } catch {
    return []
  }
}

/**
 * Bound input size and strip Markdown code blocks (fenced, indented, and nested
 * inside blockquotes/lists), inline codespans, HTML tags including `<code>` / `<pre>`
 * spans, and quoted Mexerica notices using marked's Lexer.
 */
export function stripMarkdownCode(text: string): string {
  const out: string[] = []

  collectNonCodeTokens(lexBounded(text), out, { htmlCodeDepth: 0 })

  return out.join('')
}

/**
 * Fallback echo check: matches ONLY when the comment starts with our standalone
 * top-level HTML dispatch marker AND carries our confirmation text outside code
 * and blockquotes. Inline backtick examples or fenced snippets never match.
 */
export function hasTopLevelDispatchMarker(text: string | null | undefined): boolean {
  if (!text?.includes(MEXERICA_DISPATCH_MARKER_PREFIX)) return false
  const tokens = lexBounded(text)
  const first = tokens.find((token) => token.type !== 'space')

  if (first?.type !== 'html' || !first.raw.includes(MEXERICA_DISPATCH_MARKER_PREFIX)) return false
  const out: string[] = []

  collectNonCodeTokens(tokens, out, { htmlCodeDepth: 0 })

  return out.join('').trimStart().startsWith(CONFIRMATION_TEXT_PREFIX)
}
