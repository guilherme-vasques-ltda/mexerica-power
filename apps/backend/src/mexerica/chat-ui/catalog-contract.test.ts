import { fallbackOf, parseBlock, toMarkdown } from '@mexerica/chat-ui'
import { describe, expect, test } from 'bun:test'

const SCRIPT_URL = ['javascript', 'alert(1)'].join(':')

describe('@mexerica/chat-ui backend contract', () => {
  test('validates the shared envelope and writes its Markdown fallback', () => {
    const payload = {
      v: 1,
      type: 'info-card',
      props: {
        title: 'Resumo da semana',
        stats: [
          {
            label: 'Chamados',
            value: 42,
            delta: { value: '5%', direction: 'down', good: 'down' },
          },
        ],
      },
    }

    const parsed = parseBlock(payload)

    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(fallbackOf(parsed.block)).toBe(toMarkdown(parsed.block))
      expect(fallbackOf(parsed.block)).toContain('**Resumo da semana**')
    }
  })

  test('rejects unsafe javascript URLs and unknown block types', () => {
    const unsafe = parseBlock({
      v: 1,
      type: 'callout',
      props: {
        tone: 'warning',
        body: 'Teste',
        link: { label: 'Abrir', url: SCRIPT_URL },
      },
    })

    expect(unsafe.ok).toBe(false)

    const unknown = parseBlock({ v: 1, type: 'nao-existe', props: {} })

    expect(unknown.ok).toBe(false)
  })
})
