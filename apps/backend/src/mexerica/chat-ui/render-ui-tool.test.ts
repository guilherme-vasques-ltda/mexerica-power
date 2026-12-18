import { describe, expect, test } from 'bun:test'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'

import { createRenderUiTool, renderUiToolSet } from './render-ui-tool'

import type { RenderedUiBlock } from './render-ui-tool'

const SCRIPT_URL = ['javascript', 'alert(1)'].join(':')

const VALID_CALLOUT = {
  v: 1 as const,
  type: 'callout' as const,
  props: {
    tone: 'warning' as const,
    title: 'Manutenção',
    body: 'Janela programada para domingo.',
  },
}

const VALID_INFO_CARD = {
  v: 1 as const,
  type: 'info-card' as const,
  props: {
    title: 'Pedidos da semana',
    stats: [
      {
        label: 'Total',
        value: 1240,
        delta: { value: '12%', direction: 'up' as const, good: 'up' as const },
      },
    ],
  },
}

type ToolExecutor = (
  input: unknown,
  opts: { toolCallId: string; messages: never[] },
) => RenderedUiBlock

function executorOf(uiTool: ReturnType<typeof createRenderUiTool>): ToolExecutor {
  return uiTool.execute as unknown as ToolExecutor
}

describe('render_ui tool', () => {
  test('only registers render_ui when the client announces at least one known catalog ID', () => {
    expect(renderUiToolSet(undefined)).toEqual({})
    expect(renderUiToolSet([])).toEqual({})
    expect(renderUiToolSet(['future-block@9'])).toEqual({})

    const subset = renderUiToolSet(['callout@1'])

    expect(Object.keys(subset)).toEqual(['render_ui'])
    const jsonSchema = toolInputJsonSchema(subset.render_ui?.inputSchema)

    expect(jsonSchema).toBeDefined()
  })

  test('executes valid block, populates fallback automatically, and rejects unannounced types', () => {
    const run = executorOf(createRenderUiTool({ allowedCatalog: ['callout@1'] }))
    const result = run(VALID_CALLOUT, { toolCallId: 'call-1', messages: [] })

    expect(result).toEqual({
      ...VALID_CALLOUT,
      fallback: '> [!WARNING] Manutenção\n> Janela programada para domingo.',
    })

    const withCustomFallback = run(
      { ...VALID_CALLOUT, fallback: 'Aviso em texto.' },
      { toolCallId: 'call-2', messages: [] },
    )

    expect(withCustomFallback.fallback).toBe('Aviso em texto.')

    expect(() => run(VALID_INFO_CARD, { toolCallId: 'call-3', messages: [] })).toThrow(
      /not supported/i,
    )
  })

  test('rejects invalid payloads and refuses the 11th block in the same message', () => {
    const run = executorOf(createRenderUiTool({ allowedCatalog: ['callout@1', 'info-card@1'] }))

    expect(() =>
      run(
        {
          v: 1,
          type: 'callout',
          props: { tone: 'note', body: 'Oi', link: { label: 'Abrir', url: SCRIPT_URL } },
        },
        { toolCallId: 'bad-url', messages: [] },
      ),
    ).toThrow(/invalid ui block/i)

    expect(() =>
      run({ ...VALID_CALLOUT, extraField: true }, { toolCallId: 'extra', messages: [] }),
    ).toThrow(/invalid ui block/i)

    for (let i = 0; i < 10; i += 1) {
      const ok = run(VALID_CALLOUT, { toolCallId: `ok-${String(i)}`, messages: [] })

      expect(ok.fallback).toContain('[!WARNING]')
    }

    expect(() => run(VALID_CALLOUT, { toolCallId: 'eleventh', messages: [] })).toThrow(
      /maximum 10 blocks/i,
    )
  })
})
