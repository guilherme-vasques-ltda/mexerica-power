import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type { ToolPart } from '../../components/agent/panel/parts'

const { MessageResponse } = await import('../../components/agent/MessageResponse')
const { UiBlockToolPart } = await import('./UiBlockToolPart')

const CARD = {
  v: 1,
  type: 'info-card',
  props: {
    title: 'Pedidos da semana',
    subtitle: 'Loja Exemplo',
    stats: [
      { label: 'Pedidos', value: 1240, delta: { value: '12%', direction: 'up', good: 'up' } },
      {
        label: 'Tempo de entrega',
        value: 3,
        unit: 'dias',
        delta: { value: '1 dia', direction: 'up', good: 'down' },
      },
    ],
    source: 'Painel de exemplo',
  },
}
const fence = (body: string) => `Resumo:\n\n\`\`\`mexerica-ui\n${body}\n\`\`\`\n`
const reply = (markdown: string) =>
  renderToStaticMarkup(createElement(MessageResponse, { visualize: true, children: markdown }))
const toolPart = (part: Partial<ToolPart>) =>
  renderToStaticMarkup(
    createElement(UiBlockToolPart, {
      part: {
        type: 'tool',
        toolCallId: 'c1',
        toolName: 'render_ui',
        state: 'output-available',
        ...part,
      } as ToolPart,
    }),
  )
const cardOf = (html: string) => /<section[\s\S]*<\/section>/u.exec(html)?.[0]

test('a valid block looks the same from the tool and from a fence', () => {
  const fromFence = cardOf(reply(fence(JSON.stringify(CARD))))
  const fromTool = cardOf(toolPart({ output: { ...CARD, fallback: 'x' } }))

  assert.ok(fromFence)
  assert.equal(fromFence, fromTool)
  assert.match(fromFence, /aria-label="Pedidos da semana"/)
  assert.match(fromFence, /text-status-success/)
  assert.match(fromFence, /text-status-danger/)
  assert.match(fromFence, /Painel de exemplo/)
})

test('an invalid fence shows its fallback with no error on screen', () => {
  const invalid = {
    v: 1,
    type: 'info-card',
    props: { title: 'x', stats: [] },
    fallback: '**Sem pedidos ainda**',
  }
  const html = reply(fence(JSON.stringify(invalid)))

  assert.match(html, /data-streamdown="strong">Sem pedidos ainda</)
  assert.doesNotMatch(html, /<section/)
})

test('a catalog callout matches the Markdown Callout visual, supports success + link, and sanitizes HTML', () => {
  const callout = {
    v: 1,
    type: 'callout',
    props: {
      tone: 'success',
      body: 'Atualização aplicada com **segurança** <script>alert(1)</script>.',
      link: { label: 'Ver relatório', url: 'https://status.example.com/deploy' },
    },
  }
  const fromFence = reply(fence(JSON.stringify(callout)))
  const fromTool = toolPart({ output: { ...callout, fallback: '> [!TIP] Sucesso\n> ok' } })

  assert.match(fromFence, /data-callout="success"/)
  assert.match(fromTool, /data-callout="success"/)
  assert.match(fromFence, /https:\/\/status\.example\.com\/deploy/)
  assert.match(fromFence, /Ver relatório/)
  assert.equal(fromFence.toLowerCase().includes('<script'), false)
  assert.equal(fromTool.toLowerCase().includes('<script'), false)
})

test('an incomplete call shows the fruit until the block can be drawn', () => {
  const html = toolPart({ state: 'input-streaming', input: {} })

  assert.match(html, /data-motion="loading"/)
  assert.match(html, /role="status"/)
  assert.doesNotMatch(toolPart({ output: CARD }), /data-motion=/)
})

test("a broken visual hides its internals and a person's code stays intact", () => {
  const unavailable = reply(fence('{not json'))

  assert.doesNotMatch(unavailable, /not json/)
  assert.match(unavailable, /Preview unavailable|Pré-visualização indisponível/)
  const person = renderToStaticMarkup(
    createElement(MessageResponse, { children: fence(JSON.stringify(CARD)) }),
  )

  assert.doesNotMatch(person, /<section/)
  assert.match(person, /info-card/)
})

test('failed or unreadable visuals show a short notice without the tool details', () => {
  for (const html of [
    toolPart({ state: 'output-error', errorText: 'invalid', input: CARD }),
    toolPart({ output: { type: 'invalid' } }),
  ]) {
    assert.match(html, /Preview unavailable|Pré-visualização indisponível/)
    assert.doesNotMatch(html, /<section|invalid|render_ui/)
  }
  assert.match(toolPart({ output: { fallback: 'Sem pedidos ainda' } }), /Sem pedidos ainda/)
})

test('sources block renders URL + file sources without third-party images and wires [2] citation marker', () => {
  const sources = {
    v: 1,
    type: 'sources',
    props: {
      title: 'Fontes',
      items: [
        {
          id: 1,
          title: 'Relatório Q4',
          url: 'https://docs.example.com/q4',
          snippet: 'Crescimento de 12% no trimestre.',
        },
        {
          id: 2,
          title: 'Contrato padrão',
          fileRef: { name: 'contrato.pdf', page: 4 },
          snippet: 'Cláusula 5.2 de renovação.',
        },
      ],
    },
  }
  const markdown = `O contrato prevê renovação [2] e dados em [1], sem fonte [9].\n\n\`\`\`mexerica-ui\n${JSON.stringify(sources)}\n\`\`\`\n`
  const html = reply(markdown)

  assert.match(html, /data-ui-block="sources"/)
  assert.match(html, /data-source-citation="2"/)
  assert.match(html, /aria-label="(Source 2|Fonte 2)"/)
  assert.match(html, /contrato\.pdf/)
  assert.match(html, /p\. 4/)
  assert.match(html, /docs\.example\.com/)
  assert.doesNotMatch(html, /data-source-citation="9"/)
  assert.equal(html.toLowerCase().includes('<img'), false)
})

test('a valid data-table renders typed columns, filter input, and pagination for > 50 rows', () => {
  const rows = Array.from({ length: 60 }, (_, i) => ({
    item: `Pedido ${String(i + 1)}`,
    total: (i + 1) * 10,
    link: { label: 'Abrir', url: `https://erp.example.com/orders/${String(i + 1)}` },
  }))
  const table = {
    v: 1,
    type: 'data-table',
    props: {
      title: 'Pedidos recentes',
      currency: 'BRL',
      columns: [
        { key: 'item', label: 'Pedido', type: 'text' },
        { key: 'total', label: 'Total', type: 'currency' },
        { key: 'link', label: 'Link', type: 'link' },
      ],
      rows,
      caption: 'Dados fictícios',
    },
  }
  const html = reply(fence(JSON.stringify(table)))

  assert.match(html, /data-ui-block="data-table"/)
  assert.match(html, /Pedidos recentes/)
  assert.match(html, /tabular-nums/)
  assert.match(html, /type="search"/)
  assert.match(html, /Showing 1–50 of 60|Mostrando 1–50 de 60/)
  assert.match(html, /https:\/\/erp\.example\.com\/orders\/1/)
  assert.match(html, /Dados fictícios/)
})

test('an interactive draft appears in the Bot reply from both a fence and a tool, with plain labels', () => {
  const drafts = [
    {
      v: 1,
      type: 'task-board',
      props: {
        title: 'Plano',
        columns: [
          { label: 'Hoje', tasks: [{ label: '<b>Nina</b>' }] },
          { label: 'Amanhã', tasks: [] },
        ],
      },
    },
    {
      v: 1,
      type: 'layout-plan',
      props: {
        title: 'Lugares',
        columns: 2,
        places: [{ label: '<b>Nina</b>' }, { label: 'Caju' }],
      },
    },
    {
      v: 1,
      type: 'quantity-estimate',
      props: {
        title: 'Guias',
        quantityLabel: '<b>Nina</b>',
        groupLabel: 'Grupo',
        extraLabel: 'Reserva',
        resultLabel: 'Guias',
        quantity: 696,
        perUnit: 2,
        extraPercent: 10,
        currency: 'BRL',
        unitPrice: 0.8,
      },
    },
  ]

  for (const draft of drafts) {
    for (const html of [reply(fence(JSON.stringify(draft))), toolPart({ output: draft })]) {
      assert.ok(html.includes(`data-ui-block="${draft.type}"`))
      assert.match(html, /&lt;b&gt;Nina&lt;\/b&gt;/)
      assert.doesNotMatch(html, /<b>Nina|<iframe/)
      if (draft.type === 'quantity-estimate') assert.match(html, /383/)
    }
  }
})
