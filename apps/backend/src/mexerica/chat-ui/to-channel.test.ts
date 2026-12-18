import { describe, expect, test } from 'bun:test'

import { classifyTurn, outcomeBody, plainText } from '@/lib/push/turn-outcome'
import { SlackAgentRunSink } from '@/lib/slack/stream-sink'

import {
  partsToChannelText,
  SHORT_CHANNEL_MAX_CHARS,
  toChannelEmail,
  toChannelText,
  toSlackBlockKit,
  uiBlockToText,
} from './to-channel'

const INFO_CARD = {
  v: 1,
  type: 'info-card',
  props: {
    title: 'Pedidos da semana',
    stats: [
      { label: 'Pedidos', value: 1240, delta: { value: '12%', direction: 'up', good: 'up' } },
      { label: 'Ticket médio', value: 'R$ 185' },
    ],
    source: 'ERP Vendas',
  },
}

const CALLOUT = {
  v: 1,
  type: 'callout',
  props: {
    tone: 'warning',
    title: 'Janela de manutenção',
    body: 'O banco reinicia às 03h00.',
    link: { label: 'Ver status', url: 'https://status.example.com' },
  },
}

const DATA_TABLE = {
  v: 1,
  type: 'data-table',
  props: {
    title: 'Vendas por região',
    columns: [
      { key: 'region', label: 'Região', type: 'text' },
      { key: 'total', label: 'Total', type: 'number' },
    ],
    rows: [
      { region: 'Sul', total: 420 },
      { region: 'Sudeste', total: 820 },
    ],
  },
}

const SOURCES = {
  v: 1,
  type: 'sources',
  props: {
    title: 'Fontes',
    items: [
      { id: 1, title: 'Relatório Q4', url: 'https://docs.example.com/q4' },
      { id: 2, title: 'Contrato padrão', fileRef: { name: 'contrato.pdf', page: 4 } },
    ],
  },
}

const fence = (payload: unknown) => `\`\`\`mexerica-ui\n${JSON.stringify(payload)}\n\`\`\``

describe('chat-ui channel text fallback (MEP-1096)', () => {
  test('converts all 4 Phase 1 blocks from fences and render_ui parts without raw JSON', () => {
    for (const block of [INFO_CARD, CALLOUT, DATA_TABLE, SOURCES]) {
      const fromFence = toChannelText(`Resumo:\n\n${fence(block)}`, 'slack')
      const fromParts = partsToChannelText(
        [
          { type: 'text', text: 'Resumo:' },
          { type: 'tool-render_ui', toolName: 'render_ui', output: block },
        ],
        'slack',
      )

      for (const output of [fromFence, fromParts]) {
        expect(output).not.toContain('mexerica-ui')
        expect(output).not.toContain('"v":1')
        expect(output).not.toContain('"props"')
      }
    }

    expect(uiBlockToText(INFO_CARD, 'slack')).toContain('Pedidos da semana')
    expect(uiBlockToText(INFO_CARD, 'slack')).toContain('1240')
    expect(uiBlockToText(CALLOUT, 'slack')).toContain('[!WARNING] Janela de manutenção')
    expect(uiBlockToText(DATA_TABLE, 'slack')).toContain('| Região | Total |')
    expect(uiBlockToText(SOURCES, 'slack')).toContain('[1] Relatório Q4')
  })

  test('short channels clamp blocks to <= 1000 chars and append ver no app when truncated', () => {
    const longFallback = Array.from(
      { length: 40 },
      (_, i) => `Linha ${String(i + 1)}: resumo detalhado do indicador comercial.`,
    ).join('\n')
    const hugeBlock = { ...INFO_CARD, fallback: longFallback }

    for (const channel of ['whatsapp', 'telegram', 'discord', 'line'] as const) {
      const pt = uiBlockToText(hugeBlock, channel)

      expect(Array.from(pt).length).toBeLessThanOrEqual(SHORT_CHANNEL_MAX_CHARS)
      expect(pt).toContain('ver no app')
      expect(pt).not.toContain('mexerica-ui')

      const en = uiBlockToText(hugeBlock, channel, { language: 'en-US' })

      expect(Array.from(en).length).toBeLessThanOrEqual(SHORT_CHANNEL_MAX_CHARS)
      expect(en).toContain('view in app')
    }
  })

  test('invalid, unknown, empty, or unclosed mexerica-ui fences never leak raw JSON', () => {
    const withOwnFallback = toChannelText(
      fence({ v: 1, type: 'future-block', props: {}, fallback: 'Texto pronto do bloco futuro.' }),
      'whatsapp',
    )

    expect(withOwnFallback).toBe('Texto pronto do bloco futuro.')

    const malformed = toChannelText('Antes\n```mexerica-ui\n{not-json\n```\nDepois', 'telegram')

    expect(malformed).not.toContain('{not-json')
    expect(malformed).not.toContain('mexerica-ui')
    expect(malformed).toContain('Antes')
    expect(malformed).toContain('Depois')

    const unclosed = toChannelText('Início\n```mexerica-ui\n{"v":1,"type":"info-card"', 'lark')

    expect(unclosed).not.toContain('mexerica-ui')
    expect(unclosed).not.toContain('"type":"info-card"')

    const empty = toChannelText('```mexerica-ui\n```', 'discord')

    expect(empty).not.toContain('mexerica-ui')
  })

  test('email conversion outputs safe HTML without scripts and renders images as links', () => {
    const unsafeScheme = ['java', 'script:'].join('')
    const blockWithMedia = {
      ...CALLOUT,
      fallback: `**Resumo** <script>alert(1)</script>\n\n![Gráfico mensal](https://cdn.example.com/chart.png)\n\n[Abrir](${unsafeScheme}alert(2)) e [Docs](https://docs.example.com)`,
    }
    const email = toChannelEmail(
      [
        { type: 'text', text: '# Relatório' },
        { type: 'tool-render_ui', toolName: 'render_ui', output: blockWithMedia },
        { type: 'text', text: fence(DATA_TABLE) },
      ],
      { language: 'pt-BR' },
    )

    expect(email.text).not.toContain('mexerica-ui')
    expect(email.html).toContain('<h1>Relatório</h1>')
    expect(email.html).toContain('<table><thead>')
    expect(email.html).not.toContain('<script>')
    expect(email.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(email.html).not.toContain('<img')
    expect(email.html).toContain(
      '<a href="https://cdn.example.com/chart.png" rel="noopener noreferrer">Gráfico mensal</a>',
    )
    expect(email.html).not.toContain(unsafeScheme)
    expect(email.html).toContain('Abrir e ')
    expect(email.html).toContain(
      '<a href="https://docs.example.com/" rel="noopener noreferrer">Docs</a>',
    )
  })

  test('isolated Slack Block Kit helper builds blocks for valid payloads and rejects invalid ones', () => {
    const blocks = toSlackBlockKit(INFO_CARD)

    expect(blocks).not.toBeNull()
    expect(blocks![0]).toMatchObject({ type: 'header' })
    expect(toSlackBlockKit({ v: 1, type: 'unknown', props: {} })).toBeNull()
  })

  test('Slack/WhatsApp stream sink delivers render_ui tool output and mexerica-ui fences as text', async () => {
    const sent: string[] = []
    const sink = new SlackAgentRunSink(
      (text) => {
        sent.push(text)

        return Promise.resolve()
      },
      undefined,
      undefined,
      'whatsapp',
    )
    const calloutDelta = `Veja:\n${fence(CALLOUT)}`

    sink.frame(`data: ${JSON.stringify({ type: 'text-start' })}`)
    sink.frame(`data: ${JSON.stringify({ type: 'text-delta', delta: calloutDelta })}`)
    sink.frame(
      `data: ${JSON.stringify({ type: 'tool-input-available', toolCallId: 'c1', toolName: 'render_ui', input: INFO_CARD })}`,
    )
    sink.frame(
      `data: ${JSON.stringify({ type: 'tool-output-available', toolCallId: 'c1', toolName: 'render_ui', output: INFO_CARD })}`,
    )
    sink.frame(`data: ${JSON.stringify({ type: 'atlas-turn-complete' })}`)
    await sink.settle()

    const joined = sent.join('\n')

    expect(joined).toContain('Janela de manutenção')
    expect(joined).toContain('Pedidos da semana')
    expect(joined).not.toContain('mexerica-ui')
    expect(joined).not.toContain('"props"')
  })

  test('push notification plainText and turn-outcome use block fallback instead of (code)', () => {
    const preview = plainText(`Aqui está:\n${fence(INFO_CARD)}`)

    expect(preview).toContain('Pedidos da semana')
    expect(preview).not.toContain('(code)')
    expect(preview).not.toContain('mexerica-ui')

    const outcome = classifyTurn({
      aborted: false,
      frames: [
        `data: ${JSON.stringify({ type: 'tool-input-available', toolCallId: 'r1', toolName: 'render_ui', input: CALLOUT })}`,
        `data: ${JSON.stringify({ type: 'tool-output-available', toolCallId: 'r1', output: CALLOUT })}`,
        `data: ${JSON.stringify({ type: 'atlas-turn-complete' })}`,
      ],
    })

    expect(outcome?.kind).toBe('finished')
    const body = outcomeBody(outcome!, null, 'pt-BR')

    expect(body).toContain('Janela de manutenção')
    expect(body).not.toContain('mexerica-ui')
  })
})
