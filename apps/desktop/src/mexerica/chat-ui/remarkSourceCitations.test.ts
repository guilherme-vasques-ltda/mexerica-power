import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  parseSourceCitationHref,
  remarkSourceCitations,
  SOURCE_CITATION_HREF_PREFIX,
} from './remarkSourceCitations.ts'
import { domainInitial, resolveSourceDomain, safeSourceUrl } from './sourcesHelpers.ts'

type TestNode = {
  type: string
  lang?: string
  value?: string
  url?: string
  children?: TestNode[]
}

const SOURCES_JSON = JSON.stringify({
  v: 1,
  type: 'sources',
  props: {
    items: [
      { id: 1, title: 'Relatório Q4', url: 'https://www.docs.example.com/q4' },
      { id: 2, title: 'Contrato', fileRef: { name: 'contrato.pdf', page: 4 } },
    ],
  },
})

function collectLinks(node: TestNode, out: { url: string; text: string }[] = []) {
  if (node.type === 'link' && node.url) {
    out.push({
      url: node.url,
      text: (node.children ?? []).map((c) => c.value ?? '').join(''),
    })
  }
  for (const child of node.children ?? []) collectLinks(child, out)

  return out
}

test('remarkSourceCitations links [1] and [2] when a matching sources block exists, leaving [9] and code untouched', () => {
  const tree: TestNode = {
    type: 'root',
    children: [
      {
        type: 'paragraph',
        children: [
          { type: 'text', value: 'Receita subiu [1], contrato [2], desconhecido [9] e ' },
          { type: 'inlineCode', value: '[1]' },
        ],
      },
      { type: 'code', lang: 'mexerica-ui', value: SOURCES_JSON },
    ],
  }

  remarkSourceCitations()(tree)
  const links = collectLinks(tree)

  assert.deepEqual(links, [
    { url: `${SOURCE_CITATION_HREF_PREFIX}1`, text: '1' },
    { url: `${SOURCE_CITATION_HREF_PREFIX}2`, text: '2' },
  ])
  const inlineCode = tree.children?.[0]?.children?.find((c) => c.type === 'inlineCode')

  assert.equal(inlineCode?.value, '[1]')
})

test('remarkSourceCitations leaves [1] as plain text when no sources block exists', () => {
  const tree: TestNode = {
    type: 'root',
    children: [{ type: 'paragraph', children: [{ type: 'text', value: 'Ver item [1].' }] }],
  }

  remarkSourceCitations()(tree)
  assert.deepEqual(collectLinks(tree), [])
  assert.equal(tree.children?.[0]?.children?.[0]?.value, 'Ver item [1].')
})

test('parseSourceCitationHref accepts only positive integer source anchors', () => {
  assert.equal(parseSourceCitationHref('#mexerica-source-2'), 2)
  assert.equal(parseSourceCitationHref('#mexerica-source-0'), null)
  assert.equal(parseSourceCitationHref('#mexerica-source-abc'), null)
  assert.equal(parseSourceCitationHref('https://example.com'), null)
})

test('source helpers resolve domain initials locally without third-party favicon URLs', () => {
  const domain = resolveSourceDomain({
    id: 1,
    title: 'Docs',
    url: 'https://www.docs.example.com/guide',
  })

  assert.equal(domain, 'docs.example.com')
  assert.equal(domainInitial(domain), 'D')
  assert.equal(
    safeSourceUrl({ id: 1, title: 'Docs', url: 'https://docs.example.com/guide' }),
    'https://docs.example.com/guide',
  )
  assert.equal(safeSourceUrl({ id: 2, title: 'Insecure', url: 'http://example.com/plain' }), null)
})
