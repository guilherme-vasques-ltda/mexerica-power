import { Lexer } from 'marked'

import { MAX_PARSE_INPUT_CHARS } from '../bot-dispatch/strip-code'

import type { Token, Tokens } from 'marked'

function read(token: Token): string {
  if (token.type === 'table') {
    const { header, rows } = token as Tokens.Table

    return [header, ...rows]
      .map((row) => row.map((cell) => cell.tokens.map(read).join('')).join(' '))
      .join('\n')
  }
  if (token.type === 'list') return (token as Tokens.List).items.map(read).join('\n')
  if (token.type === 'br') return '\n'
  if (['image', 'html', 'def', 'hr', 'space', 'checkbox'].includes(token.type)) return ''
  if ('tokens' in token && token.tokens)
    return token.tokens.map(read).join(['list_item', 'blockquote'].includes(token.type) ? '\n' : '')

  return 'text' in token && typeof token.text === 'string' ? token.text : ''
}

/** What a person reads of a Markdown message: no marks, link targets or images. A long message is
 * read up to the parser's limit. */
export function visibleText(markdown: string): string {
  try {
    return Lexer.lex(markdown.slice(0, MAX_PARSE_INPUT_CHARS)).map(read).join('\n')
  } catch {
    // Quotes nested thousands deep exhaust the stack.
    return ''
  }
}
