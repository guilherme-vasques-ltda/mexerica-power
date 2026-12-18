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
      now: 0,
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

test('a block this app does not draw shows its Markdown fallback', () => {
  const callout = { v: 1, type: 'callout', props: { tone: 'tip', body: 'Exemplo de dica' } }

  assert.match(toolPart({ output: callout }), /Exemplo de dica/)
  assert.match(reply(fence(JSON.stringify(callout))), /Exemplo de dica/)
})

test("a fence with nothing to show stays code, and a person's reply is not drawn", () => {
  assert.match(reply(fence('{not json')), /\{not json/)
  const person = renderToStaticMarkup(
    createElement(MessageResponse, { children: fence(JSON.stringify(CARD)) }),
  )

  assert.doesNotMatch(person, /<section/)
})

test('a failed render_ui call keeps the tool row', () => {
  const html = toolPart({ state: 'output-error', errorText: 'invalid', input: CARD })

  assert.doesNotMatch(html, /<section/)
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
