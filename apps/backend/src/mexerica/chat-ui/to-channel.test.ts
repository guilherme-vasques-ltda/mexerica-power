import { toMarkdown } from '@mexerica/chat-ui'
import { describe, expect, test } from 'bun:test'

import { CHANNEL_BLOCK_MAX_CHARS, blockText, blocksToText, uiPartText } from './to-channel'

const CARD = {
  v: 1,
  type: 'info-card',
  props: { title: 'Pedidos da semana', stats: [{ label: 'Pedidos', value: 1240 }] },
}
const fence = (body: string) => `Resumo:\n\n\`\`\`mexerica-ui\n${body}\n\`\`\`\n\nFim.`

describe('blocks as text where none is drawn (MEP-1096)', () => {
  test('a valid fence becomes its Markdown, never its JSON', () => {
    const text = blocksToText(fence(JSON.stringify(CARD)))

    expect(text).toBe(`Resumo:\n\n${toMarkdown(CARD as never)}\n\nFim.`)
    expect(text).not.toContain('mexerica-ui')
    expect(text).not.toContain('"props"')
  })

  test("an invalid block keeps the Bot's fallback, or leaves nothing", () => {
    const invalid = { v: 1, type: 'info-card', props: { title: 'x', stats: [] } }

    expect(blocksToText(fence(JSON.stringify({ ...invalid, fallback: 'Sem pedidos ainda' })))).toBe(
      'Resumo:\n\nSem pedidos ainda\n\nFim.',
    )
    expect(blocksToText(fence(JSON.stringify(invalid)))).toBe('Resumo:\n\nFim.')
    expect(blocksToText(fence('{not json'))).toBe('Resumo:\n\nFim.')
  })

  test('a fence still being written is left out until it closes', () => {
    expect(blocksToText('Resumo:\n\n```mexerica-ui\n{"v":1,"type":"info')).toBe('Resumo:\n\n')
  })

  test('text with no block is untouched', () => {
    const plain = 'Nada aqui.\n\n\n```json\n{}\n```'

    expect(blocksToText(plain)).toBe(plain)
  })

  test('a long block is cut for a chat app, with a pointer to the app', () => {
    const long = { v: 1, type: 'map', props: {}, fallback: 'Pedido em atraso. '.repeat(200) }
    const text = blockText(long, CHANNEL_BLOCK_MAX_CHARS)

    expect(text.length).toBeLessThanOrEqual(CHANNEL_BLOCK_MAX_CHARS)
    expect(text.endsWith('(abra o app para ver tudo)')).toBe(true)
    expect(
      blockText(long, CHANNEL_BLOCK_MAX_CHARS, 'en').endsWith('(open the app to see all of it)'),
    ).toBe(true)
    expect(
      blockText(long, CHANNEL_BLOCK_MAX_CHARS, 'ja-JP').endsWith(
        '（すべてはアプリで確認できます）',
      ),
    ).toBe(true)
    expect(blockText(CARD, CHANNEL_BLOCK_MAX_CHARS)).toBe(toMarkdown(CARD as never))
  })

  test('a text to send is never cut in half, and says what the card says', () => {
    const body = 'Oi, Ana! '.repeat(300).trim()
    const draft = {
      v: 1,
      type: 'message-draft',
      props: { to: 'ana@exemplo.com', body },
      fallback: '[Oi](https://exemplo.com)',
    }

    expect(blockText(draft, CHANNEL_BLOCK_MAX_CHARS)).toBe(`→ ana@exemplo.com\n\n${body}`)
  })

  test('a render_ui part becomes its text; other parts are not blocks', () => {
    expect(uiPartText({ type: 'tool-render_ui', output: { ...CARD, label: 'x' } })).toBe(
      toMarkdown(CARD as never),
    )
    expect(uiPartText({ toolName: 'mcp__tools__render_ui', output: null })).toBe('')
    expect(uiPartText({ toolName: 'render_chart', output: CARD })).toBeNull()
    expect(uiPartText('text')).toBeNull()
  })
})
