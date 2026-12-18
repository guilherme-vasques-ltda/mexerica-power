import { describe, expect, test } from 'bun:test'

import { withoutToolOutputs } from '@/lib/agent/db/transcript-tool-output'

import { sanitizeAssistantUiParts, sanitizeUiFencesInText } from './ui-fences'

const SCRIPT_URL = ['javascript', 'alert(1)'].join(':')

const VALID_INFO_CARD = {
  v: 1,
  type: 'info-card',
  props: {
    title: 'Pedidos da semana',
    stats: [{ label: 'Pedidos', value: 1240 }],
  },
}

describe('mexerica-ui fence validation', () => {
  test('populates missing fallback on valid mexerica-ui fence', () => {
    const input = `Resumo:\n\n\`\`\`mexerica-ui\n${JSON.stringify(VALID_INFO_CARD)}\n\`\`\`\n\nFim.`
    const output = sanitizeUiFencesInText(input)

    expect(output).toContain('```mexerica-ui')
    const jsonMatch = output.match(/```mexerica-ui\n([^\n]+)\n```/u)

    expect(jsonMatch?.[1]).toBeDefined()
    const stored = JSON.parse(jsonMatch![1]!) as { fallback?: string }

    expect(stored.fallback).toBe('**Pedidos da semana**\n\n- Pedidos: 1240')
  })

  test('replaces invalid fence with its fallback when available, or downgrades to json fence', () => {
    const invalidWithFallback = [
      '```mexerica-ui',
      JSON.stringify({
        v: 1,
        type: 'callout',
        props: { tone: 'note', body: 'Teste', link: { label: 'Ir', url: SCRIPT_URL } },
        fallback: 'Fallback seguro em texto.',
      }),
      '```',
    ].join('\n')

    expect(sanitizeUiFencesInText(invalidWithFallback)).toBe('Fallback seguro em texto.')

    const brokenWithoutFallback = '```mexerica-ui\n{not valid json\n```'

    expect(sanitizeUiFencesInText(brokenWithoutFallback)).toBe('```json\n{not valid json\n```')
  })

  test('replaces unannounced block type with catalog fallback Markdown', () => {
    const input = `\`\`\`mexerica-ui\n${JSON.stringify(VALID_INFO_CARD)}\n\`\`\``
    const output = sanitizeUiFencesInText(input, { allowedIds: ['callout@1'] })

    expect(output).toBe('**Pedidos da semana**\n\n- Pedidos: 1240')
  })

  test('enforces combined 10-block limit across render_ui tool parts and mexerica-ui fences', () => {
    const toolParts = Array.from({ length: 8 }, (_, i) => ({
      type: 'tool-render_ui',
      toolCallId: `t-${i}`,
      state: 'output-available',
      output: { ...VALID_INFO_CARD, fallback: '**Pedidos da semana**' },
    }))
    const fence = `\`\`\`mexerica-ui\n${JSON.stringify(VALID_INFO_CARD)}\n\`\`\``
    const parts = [...toolParts, { type: 'text', text: [fence, fence, fence].join('\n\n') }]
    const sanitized = sanitizeAssistantUiParts(parts)
    const textPart = sanitized.at(-1) as { text: string }
    const remainingFences = textPart.text.match(/```mexerica-ui/gu) ?? []

    expect(remainingFences).toHaveLength(2)
    expect(textPart.text).toContain('**Pedidos da semana**\n\n- Pedidos: 1240')
  })

  test('keeps ordinary code fences untouched and preserves render_ui output in transcripts', () => {
    const code = '```ts\nconst x = "mexerica-ui"\n```'

    expect(sanitizeUiFencesInText(code)).toBe(code)

    const kept = withoutToolOutputs([
      {
        type: 'tool-render_ui',
        toolCallId: 'u1',
        output: { ...VALID_INFO_CARD, fallback: '**Pedidos**' },
      },
      { type: 'tool-bash', toolCallId: 'b1', output: 'huge stdout' },
    ])

    expect((kept[0] as { output?: unknown }).output).toBeDefined()
    expect((kept[1] as { output?: unknown }).output).toBeUndefined()
  })
})
