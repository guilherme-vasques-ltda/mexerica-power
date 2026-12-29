import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { catalogCardOf, catalogDecision } from './mcp-catalog-contract'
import { CatalogApprovalPanel } from './McpCatalogApproval'

const card = {
  version: 1,
  nonce: 'a'.repeat(64),
  waitId: 'fixture-wait',
  server: 'Library',
  tool: 'firecrawl_search',
  arguments: { query: '<b>do not render this as markup</b>', limit: 2 },
  afterRead: true,
} as const

test('shows the real action and every value as inert text, with only one-shot controls', () => {
  const safe = catalogCardOf(card)

  if (!safe) throw new Error('must accept the V1 fixture')
  const html = renderToStaticMarkup(
    <CatalogApprovalPanel
      card={safe}
      choose={() => {
        throw new Error('Rendering cannot decide the card')
      }}
    />,
  )

  expect(html).toContain('Library')
  expect(html).toContain('Search the public web')
  expect(html).toContain('this request came after')
  expect(html).toContain('&lt;b&gt;do not render this as markup&lt;/b&gt;')
  expect(html).toMatch(/>limit<\/dt><dd[^>]*><bdi>2<\/bdi><\/dd>/u)
  expect(html).toContain('Approve once')
  expect(html).toContain('Deny')
  expect(html).not.toContain('Always')
  expect(html).not.toContain(card.nonce)
  expect(html).not.toContain(card.waitId)
})

test('the decision carries the V1 proof, not the visible arguments or a generic wait', () => {
  const parsed = catalogCardOf(card)

  if (!parsed) throw new Error('must accept the V1 fixture')
  expect(catalogDecision(parsed, 'reject')).toEqual({
    version: 1,
    nonce: card.nonce,
    waitId: card.waitId,
    option: 'reject',
  })
  expect(catalogCardOf({ ...card, version: 0 })).toBeUndefined()
  expect(catalogCardOf({ ...card, nonce: card.waitId })).toBeUndefined()
  expect(catalogCardOf({ ...card, arguments: { query: { not: 'displayable' } } })).toBeUndefined()
})

test('ordinary tools show the exact action, unknown effects and full nested values as plain text', () => {
  const parsed = catalogCardOf({
    ...card,
    ordinary: true,
    externalRead: true,
    tool: 'ordinary_lookup',
    arguments: { query: { words: ['<b>plain</b>', 7, null] } },
  })

  if (!parsed) throw new Error('expect ordinary card')
  const html = renderToStaticMarkup(
    <CatalogApprovalPanel
      card={parsed}
      choose={() => {
        throw new Error('must not choose during rendering')
      }}
    />,
  )

  expect(html).toContain('External tool')
  expect(html).toContain('<code>ordinary_lookup</code>')
  expect(html).toContain('are not classified')
  expect(html).toContain('read external data')
  expect(html).toContain('&lt;b&gt;plain&lt;/b&gt;')
})
