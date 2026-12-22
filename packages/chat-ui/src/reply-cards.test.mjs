import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { fallbackOf, parseBlock, sortStatusItems, toMarkdown } from './index.mjs'

const fixture = JSON.parse(
  readFileSync(new URL('../fixtures/reply-cards-contract.json', import.meta.url), 'utf8'),
)
const draft = (props, extra = {}) => ({ v: 1, type: 'message-draft', props, ...extra })

test('the shared reply-card cases match the catalog', () => {
  for (const { name, block, drawn, order } of fixture.cases) {
    const parsed = parseBlock(block)

    assert.equal(parsed.ok ? parsed.block.type : null, drawn, name)
    if (order)
      assert.deepEqual(
        sortStatusItems(parsed.block.props.items).map((item) => item.label),
        order,
      )
  }
})

test('a draft reads as plain text where no card is drawn', () => {
  assert.equal(
    toMarkdown(
      draft({ to: 'ana@exemplo.com', subject: 'Reunião', body: 'Oi, Ana!\n\nAbraço,\nBruno' }),
    ),
    '→ ana@exemplo.com\n\n**Reunião**\n\nOi, Ana!\n\nAbraço,  \nBruno',
  )
  assert.equal(toMarkdown(draft({ body: 'Oi!' })), 'Oi!')
})

test('no link, image, HTML or code comes out of the fallback', () => {
  const text = toMarkdown(
    draft({
      subject: 'a** [x](https://exemplo.com)',
      body: '[clique](https://exemplo.com)\n![i](https://exemplo.com/i.png)\n[r]: https://exemplo.com\n<script>x</script>\n```mexerica-ui\n{}\n```\n\\`c\\`\n~~~html',
    }),
  )

  assert.doesNotMatch(text, /(?<!\\)\][(:]/u)
  assert.doesNotMatch(text, /(?<!\\)<[a-z/]/iu)
  assert.doesNotMatch(text, /(?<!\\)(?:\\\\)*[`~]/u)
  assert.doesNotMatch(text, /a\*\*/u)
})

test("the Bot's own fallback never replaces what the card says", () => {
  const block = draft({ body: 'Oi!' }, { fallback: '[Oi!](https://exemplo.com)' })
  const parsed = parseBlock(block)

  assert.equal(parsed.ok, true)
  assert.equal(fallbackOf(parsed.block), 'Oi!')
})

test('a list says each situation with its symbol, problems first', () => {
  const list = {
    v: 1,
    type: 'status-list',
    props: {
      title: 'Envio',
      items: [
        { label: 'Loja Centro', status: 'done' },
        { label: 'Loja Norte', status: 'waiting' },
        { label: 'Loja Sul', status: 'failed', detail: 'Senha recusada' },
      ],
    },
  }

  assert.equal(
    toMarkdown(list),
    '**Envio**\n\n- ✗ Loja Sul: Senha recusada\n- … Loja Norte\n- ✓ Loja Centro',
  )
})
