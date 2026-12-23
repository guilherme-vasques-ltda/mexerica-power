import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const { MessageResponse } = await import('../../components/agent/MessageResponse')

const reply = (block: unknown) =>
  renderToStaticMarkup(
    createElement(MessageResponse, {
      visualize: true,
      children: `\`\`\`mexerica-ui\n${JSON.stringify(block)}\n\`\`\`\n`,
    }),
  )

test('a text to send shows its fields and one button, and nothing in it is a link or runs', () => {
  const html = reply({
    v: 1,
    type: 'message-draft',
    props: {
      to: 'ana@exemplo.com',
      subject: 'Reunião',
      body: '[clique](https://exemplo.com)\n<script>alert(1)</script>\n<img src=x>',
    },
  })

  assert.match(html, /data-ui-block="message-draft"/)
  assert.match(html, /ana@exemplo\.com/)
  assert.match(html, /Reunião/)
  assert.match(html, /\[clique\]\(https:\/\/exemplo\.com\)/)
  assert.match(html, /&lt;script&gt;/)
  assert.equal(html.match(/<button/g)?.length, 1)
  assert.doesNotMatch(html, /<a |<script|<img/)
})

test('a text with invisible characters is not drawn as a card', () => {
  const html = reply({
    v: 1,
    type: 'message-draft',
    props: { body: `Pague para ${String.fromCodePoint(0x202e)}abc` },
  })

  assert.doesNotMatch(html, /data-ui-block/)
})

test('a list shows problems first, each with its situation in words', () => {
  const html = reply({
    v: 1,
    type: 'status-list',
    props: {
      title: 'Envio',
      items: [
        { label: 'Loja Centro', status: 'done' },
        { label: 'Loja Norte', status: 'waiting' },
        { label: 'Loja Sul', status: 'failed', detail: '[ver](https://exemplo.com)' },
      ],
    },
  })
  const at = (text: string) => html.indexOf(text)

  assert.ok(at('Loja Sul') < at('Loja Norte') && at('Loja Norte') < at('Loja Centro'))
  assert.match(html, /(Failed|Falhou) 1 · (Waiting|Esperando) 1 · (Done|Pronto) 1/)
  assert.doesNotMatch(html, /<a /)
})
