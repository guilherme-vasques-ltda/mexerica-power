import { lexBounded } from '../bot-dispatch/strip-code'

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
  if (token.type === 'html')
    return token.raw.replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/<[^<>]*>/g, '')
  if (['image', 'def', 'hr', 'space', 'checkbox'].includes(token.type)) return ''
  if ('tokens' in token && token.tokens)
    return token.tokens.map(read).join(['list_item', 'blockquote'].includes(token.type) ? '\n' : '')

  return 'text' in token && typeof token.text === 'string' ? token.text : ''
}

/** What a person reads of a Markdown message: no marks, link targets or images. */
export function visibleText(markdown: string): string {
  return lexBounded(markdown).map(read).join('\n')
}
