import { MAX_BLOCKS_PER_MESSAGE, toMarkdown } from '@mexerica/chat-ui'
import { describe, expect, test } from 'bun:test'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'

import { createRenderUiTool, renderUiTools } from './render-ui-tool'
import { withStoredUiBlocks } from './stored-ui-blocks'

import type { z } from 'zod'

const CALLOUT = { v: 1, type: 'callout', props: { tone: 'warning', body: 'Backup pendente' } }
const CARD = {
  v: 1,
  type: 'info-card',
  props: { title: 'Semana de teste', stats: [{ label: 'Pedidos', value: 42 }] },
}
const SCRIPT_URL = ['javascript', 'alert(1)'].join(':')

type RenderUiTool = ReturnType<typeof createRenderUiTool>

const schemaOf = (tool: RenderUiTool) => tool.inputSchema as unknown as z.ZodTypeAny
const run = (tool: RenderUiTool, input: unknown) =>
  (tool.execute as (input: unknown, options: unknown) => Promise<unknown>)(input, {})

describe('render_ui', () => {
  test('a valid block comes back with its fallback filled', async () => {
    const tool = createRenderUiTool({ allowedIds: ['callout@1'] })
    const input = schemaOf(tool).parse({ label: 'Aviso', ...CALLOUT })
    const output = (await run(tool, input)) as Record<string, unknown>

    expect(output).toMatchObject(CALLOUT)
    expect(output.fallback).toBe(toMarkdown(CALLOUT as never))
    expect(output).not.toHaveProperty('label')
  })

  test("the Bot's own fallback is kept", async () => {
    const tool = createRenderUiTool({ allowedIds: ['callout@1'] })
    const output = (await run(tool, { ...CALLOUT, fallback: 'Aviso: backup pendente' })) as {
      fallback: string
    }

    expect(output.fallback).toBe('Aviso: backup pendente')
  })

  test("a text to send never takes the Bot's own fallback, nor invisible characters", async () => {
    const tool = createRenderUiTool({ allowedIds: ['message-draft@1'] })
    const draft = {
      v: 1,
      type: 'message-draft',
      props: { to: 'ana@exemplo.com', body: 'Oi, Ana!' },
    }
    const output = (await run(tool, { ...draft, fallback: '[Oi](https://exemplo.com)' })) as {
      fallback: string
    }

    expect(output.fallback).toBe('→ ana@exemplo.com\n\nOi, Ana!')
    const hidden = { ...draft, props: { body: `Oi${String.fromCodePoint(0x202e)}` } }

    await expect(run(tool, hidden)).rejects.toThrow('invisible characters')
  })

  test('an invalid block is refused with a reason the Bot can act on', async () => {
    const tool = createRenderUiTool({ allowedIds: ['callout@1'] })
    const unsafe = {
      ...CALLOUT,
      props: { ...CALLOUT.props, link: { label: 'x', url: SCRIPT_URL } },
    }
    const result = schemaOf(tool).safeParse({ label: 'Aviso', ...unsafe })

    expect(result.success).toBe(false)
    await expect(run(tool, unsafe)).rejects.toThrow()
    await expect(run(tool, { v: 2, type: 'callout', props: CALLOUT.props })).rejects.toThrow(
      'Unsupported envelope version',
    )
  })

  test('a block the client did not announce is refused', async () => {
    const tool = createRenderUiTool({ allowedIds: ['callout@1'] })

    expect(schemaOf(tool).safeParse({ label: 'Resumo', ...CARD }).success).toBe(false)
    await expect(run(tool, CARD)).rejects.toThrow('not supported by this client')
  })

  test('the block past the per-message limit is refused', async () => {
    const tool = createRenderUiTool({ allowedIds: ['callout@1'], turn: 'conv-limit:turn-1' })

    for (let i = 0; i < MAX_BLOCKS_PER_MESSAGE; i++) await run(tool, CALLOUT)
    await expect(run(tool, CALLOUT)).rejects.toThrow('write the rest as Markdown')
    const next = createRenderUiTool({ allowedIds: ['callout@1'], turn: 'conv-limit:turn-2' })

    expect(await run(next, CALLOUT)).toMatchObject(CALLOUT)
  })

  test('its input schema is an object, as tool definitions require', () => {
    const tool = createRenderUiTool({ allowedIds: ['callout@1', 'info-card@1'] })
    const schema = toolInputJsonSchema(tool.inputSchema)

    expect(schema.type).toBe('object')
    expect(Object.keys(schema.properties as object)).toEqual([
      'label',
      'v',
      'type',
      'props',
      'fallback',
    ])
  })

  test('offered only to a client that announced blocks', () => {
    expect(renderUiTools({ sessionId: 's' })).toEqual({})
    expect(renderUiTools({ sessionId: 's', uiCatalog: [] })).toEqual({})
    expect(renderUiTools({ sessionId: 's', uiCatalog: ['timeline@1'] })).toEqual({})
    expect(Object.keys(renderUiTools({ sessionId: 's', uiCatalog: ['callout@1'] }))).toEqual([
      'render_ui',
    ])
  })
})

const fence = (body: string) => `Antes\n\n\`\`\`mexerica-ui\n${body}\n\`\`\`\n\nDepois`
const textOf = (parts: unknown[]) => (parts[0] as { text: string }).text

describe('blocks in a stored Bot message', () => {
  test('a valid fence is kept with its fallback filled', () => {
    const [part] = withStoredUiBlocks([{ type: 'text', text: fence(JSON.stringify(CALLOUT)) }])
    const body = /```mexerica-ui\n(.*)\n```/u.exec((part as { text: string }).text)?.[1]

    expect(JSON.parse(body ?? '')).toEqual({ ...CALLOUT, fallback: toMarkdown(CALLOUT as never) })
  })

  test("an invalid fence becomes the Bot's fallback", () => {
    const invalid = { v: 1, type: 'callout', props: {}, fallback: 'Aviso: backup pendente' }
    const text = textOf(
      withStoredUiBlocks([{ type: 'text', text: fence(JSON.stringify(invalid)) }]),
    )

    expect(text).toBe('Antes\n\nAviso: backup pendente\n\nDepois')
  })

  test('an invalid fence without a fallback becomes a plain code block', () => {
    const text = textOf(withStoredUiBlocks([{ type: 'text', text: fence('{not json') }]))

    expect(text).toBe('Antes\n\n```json\n{not json\n```\n\nDepois')
  })

  test('an unknown block type with a fallback becomes that fallback', () => {
    const unknown = { v: 1, type: 'map', props: {}, fallback: 'Mapa: Rua Exemplo, 100' }
    const text = textOf(
      withStoredUiBlocks([{ type: 'text', text: fence(JSON.stringify(unknown)) }]),
    )

    expect(text).toContain('Mapa: Rua Exemplo, 100')
    expect(text).not.toContain('mexerica-ui')
  })

  test('the 11th block of a message, fence or tool, is stored as its fallback', () => {
    const tools = Array.from({ length: 6 }, (_, i) => ({
      type: 'tool-render_ui',
      toolCallId: `c${String(i)}`,
      state: 'output-available',
      output: CALLOUT,
    }))
    const fences = Array.from({ length: 5 }, () => fence(JSON.stringify(CARD))).join('\n\n')
    const stored = withStoredUiBlocks([...tools, { type: 'text', text: fences }])
    const text = (stored.at(-1) as { text: string }).text

    expect(
      stored.slice(0, 6).every((part) => (part as { type: string }).type === 'tool-render_ui'),
    ).toBe(true)
    expect(text.match(/```mexerica-ui/gu)).toHaveLength(4)
    expect(text).toContain(toMarkdown(CARD as never))
  })

  test('a render_ui result past the limit becomes a text part', () => {
    const part = {
      type: 'tool-render_ui',
      toolCallId: 'x',
      state: 'output-available',
      output: CALLOUT,
    }
    const stored = withStoredUiBlocks(Array.from({ length: 11 }, () => part))

    expect(stored[10]).toEqual({ type: 'text', text: toMarkdown(CALLOUT as never) })
  })

  test('other parts and messages without blocks are left as they are', () => {
    const parts = [
      { type: 'text', text: 'Sem blocos aqui' },
      { type: 'tool-render_chart', output: { title: 'x' } },
      { type: 'text', text: '```mexerica-ui\nainda escrevendo' },
    ]
    const stored = withStoredUiBlocks(parts)

    stored.forEach((part, i) => expect(part).toBe(parts[i]))
  })
})

test('the Bot can deliver a draft through the full Desktop tool schema', async () => {
  const { CATALOG_IDS } = await import('@mexerica/chat-ui')
  const tool = createRenderUiTool({ allowedIds: CATALOG_IDS })
  const draft = {
    v: 1,
    type: 'layout-plan',
    props: {
      title: 'Feira',
      columns: 2,
      places: [{ label: 'Frutas', symbol: 'fruit' }, { label: 'Pães' }],
    },
  }

  const input = schemaOf(tool).parse({ ...draft, label: 'Mapa das bancas' })
  const output = await run(tool, input)

  expect(output).toEqual({ ...draft, fallback: '**Feira**\n\n1. Frutas\n2. Pães' })
  expect(withStoredUiBlocks([{ type: 'tool-render_ui', output }])).toEqual([
    { type: 'tool-render_ui', output },
  ])
  expect(tool.description).toContain('layout-plan')
  expect(createRenderUiTool({ allowedIds: ['info-card@1'] }).description).not.toContain(
    'layout-plan',
  )
})
