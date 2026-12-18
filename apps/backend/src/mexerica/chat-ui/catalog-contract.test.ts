import {
  CATALOG_IDS,
  buildEnvelopeSchema,
  fallbackOf,
  parseBlock,
  toMarkdown,
} from '@mexerica/chat-ui'
import { describe, expect, test } from 'bun:test'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'

const SCRIPT_URL = ['javascript', 'alert(1)'].join(':')

describe('@mexerica/chat-ui backend contract', () => {
  test('validates shared envelope and converts to tool JSON Schema cleanly', () => {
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

    const schema = buildEnvelopeSchema(CATALOG_IDS)
    const jsonSchema = toolInputJsonSchema(schema)

    expect(jsonSchema).toBeDefined()
    expect(Array.isArray(jsonSchema.anyOf)).toBe(true)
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
