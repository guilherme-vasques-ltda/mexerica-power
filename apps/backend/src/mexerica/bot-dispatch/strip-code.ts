import { Lexer } from 'marked'

import type { Token, Tokens } from 'marked'

export const MAX_PARSE_INPUT_CHARS = 32_768
export const MEXERICA_DISPATCH_MARKER = '<!-- mexerica:bot-dispatch -->'

function isQuotedMexericaDispatchBlock(token: Tokens.Blockquote): boolean {
  const raw = token.raw

  return raw.includes(MEXERICA_DISPATCH_MARKER) || raw.includes('mexerica://thread/')
}

function collectTableCellText(cells: readonly Tokens.TableCell[], out: string[]): void {
  for (const cell of cells) {
    if (cell.tokens.length) collectNonCodeTokens(cell.tokens, out)
    else if (cell.text) out.push(cell.text)
    out.push(' ')
  }
}

function collectListText(token: Tokens.List, out: string[]): void {
  for (const item of token.items) {
    if (item.tokens.length) collectNonCodeTokens(item.tokens, out)
    else if (item.text) out.push(item.text)
    out.push('\n')
  }
}

function collectContainerTokens(token: Token, out: string[]): boolean {
  if ('tokens' in token && Array.isArray(token.tokens) && token.tokens.length > 0) {
    collectNonCodeTokens(token.tokens, out)

    return true
  }

  return false
}

function collectTableText(table: Tokens.Table, out: string[]): void {
  collectTableCellText(table.header, out)
  for (const row of table.rows) collectTableCellText(row, out)
}

function collectLeafToken(token: Token, out: string[]): void {
  if ((token.type === 'text' || token.type === 'escape') && 'text' in token) {
    if (typeof token.text === 'string') out.push(token.text)

    return
  }
  if (token.type === 'space' || token.type === 'br') out.push('\n')
}

function collectSingleToken(token: Token, out: string[]): void {
  if (token.type === 'code' || token.type === 'codespan' || token.type === 'html') {
    out.push(' ')

    return
  }
  if (token.type === 'blockquote') {
    const bq = token as Tokens.Blockquote

    if (!isQuotedMexericaDispatchBlock(bq)) collectNonCodeTokens(bq.tokens, out)
    out.push('\n')

    return
  }
  if (token.type === 'list') {
    collectListText(token as Tokens.List, out)

    return
  }
  if (token.type === 'table') {
    collectTableText(token as Tokens.Table, out)

    return
  }
  if (collectContainerTokens(token, out)) {
    if (token.type === 'paragraph' || token.type === 'heading') out.push('\n')

    return
  }
  collectLeafToken(token, out)
}

function collectNonCodeTokens(tokens: readonly Token[], out: string[]): void {
  for (const token of tokens) collectSingleToken(token, out)
}

/**
 * Bound input size and strip Markdown code blocks (fenced, indented, and nested
 * inside blockquotes/lists), inline codespans, HTML, and quoted Mexerica notices
 * using marked's Lexer.
 */
export function stripMarkdownCode(text: string): string {
  const bounded = text.slice(0, MAX_PARSE_INPUT_CHARS)
  const tokens = Lexer.lex(bounded)
  const out: string[] = []

  collectNonCodeTokens(tokens, out)

  return out.join('')
}

/** Check whether top-level (non-quoted) Markdown contains the server dispatch marker. */
export function hasTopLevelDispatchMarker(text: string | null | undefined): boolean {
  if (!text?.includes(MEXERICA_DISPATCH_MARKER)) return false
  const bounded = text.slice(0, MAX_PARSE_INPUT_CHARS)
  const tokens = Lexer.lex(bounded)

  return tokens.some(
    (token) => token.type !== 'blockquote' && token.raw.includes(MEXERICA_DISPATCH_MARKER),
  )
}
