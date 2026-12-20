import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'

import { z } from 'zod'

import {
  CATALOG,
  CATALOG_IDS,
  CATALOG_VERSION,
  MAX_BLOCK_BYTES,
  MAX_BLOCKS_PER_MESSAGE,
  MAX_FALLBACK_LENGTH,
  MAX_TABLE_COLUMNS,
  MAX_TABLE_ROWS,
  MAX_TITLE_LENGTH,
  buildEnvelopeSchema,
  createBlockDefinition,
  createCatalog,
  fallbackOf,
  filterCatalogIds,
  formatBlockId,
  isSafeHttpsUrl,
  isSafeUrl,
  parseBlock,
  parseBlockId,
  parseBlocks,
  toMarkdown,
  fitMapView,
  MAP_SIZE,
  projectToWorld,
  EVIDENCE_INTERNAL_SOURCE_KINDS,
  bindEvidenceCheckToTurnSources,
  evaluateEvidenceCheck,
  isEvidenceSourceExpired,
  isValidIsoDateOrDateTime,
} from './index.mjs'
import { SCHEMA_OUTPUT_PATH, generateCatalogJsonSchema } from '../scripts/build-schema.mjs'

const VALID_CALLOUT = {
  v: 1,
  type: 'callout',
  props: {
    tone: 'warning',
    title: 'Janela de manutenção',
    body: 'O serviço ficará indisponível por 15 minutos.\nSalve seu trabalho antes das 22h.',
    link: {
      label: 'Ver cronograma',
      url: 'https://exemplo.com/manutencao',
    },
  },
}

const VALID_INFO_CARD = {
  v: 1,
  type: 'info-card',
  props: {
    title: 'Pedidos da semana',
    subtitle: 'Resumo consolidado da loja fictícia',
    stats: [
      {
        label: 'Pedidos',
        value: 1240,
        delta: { value: '12%', direction: 'up', good: 'up' },
      },
      {
        label: 'Tempo médio',
        value: 4.2,
        unit: 'min',
        delta: { value: '8%', direction: 'down', good: 'down' },
      },
      {
        label: 'NPS',
        value: '72',
        delta: { value: '0%', direction: 'flat' },
      },
    ],
    source: 'Painel interno',
    asOf: '2026-12-18',
  },
}

const VALID_DATA_TABLE = {
  v: 1,
  type: 'data-table',
  props: {
    title: 'Ranking de itens',
    currency: 'BRL',
    caption: 'Dados fictícios do período',
    columns: [
      { key: 'sku', label: 'Item', type: 'text' },
      { key: 'qty', label: 'Qtd', type: 'number' },
      { key: 'total', label: 'Total', type: 'currency' },
      { key: 'doc', label: 'Link', type: 'link' },
    ],
    rows: [
      {
        sku: 'Produto A | Especial',
        qty: 15,
        total: 1500,
        doc: { label: 'Ficha A', url: 'https://exemplo.com/a' },
      },
      {
        sku: 'Produto B',
        qty: 8,
        total: 640,
        doc: 'https://exemplo.com/b',
      },
      {
        sku: 'Produto C',
        qty: 0,
        total: null,
        doc: 'mailto:suporte@exemplo.com',
      },
    ],
  },
}

const VALID_SOURCES = {
  v: 1,
  type: 'sources',
  props: {
    items: [
      {
        id: 1,
        title: 'Relatório anual',
        url: 'https://exemplo.com/relatorio',
        snippet: 'Resumo do trimestre com dados fictícios.',
      },
      {
        id: 2,
        title: 'Manual operacional',
        fileRef: { name: 'manual-operacional.pdf', page: 12 },
      },
      {
        id: 3,
        title: 'Canal de suporte',
        url: 'mailto:suporte@exemplo.com',
        domain: 'exemplo.com',
      },
    ],
  },
}

describe('@mexerica/chat-ui catalog metadata and registry', () => {
  test('exposes versioned catalog IDs and hard limits', () => {
    assert.equal(CATALOG_VERSION, 1)
    assert.equal(MAX_BLOCK_BYTES, 65536)
    assert.equal(MAX_BLOCKS_PER_MESSAGE, 10)
    assert.deepEqual(CATALOG_IDS, [
      'callout@1',
      'info-card@1',
      'data-table@1',
      'sources@1',
      'link-preview@1',
      'map@1',
      'evidence-check@1',
    ])
    assert.equal(formatBlockId('info-card', 1), 'info-card@1')
    assert.deepEqual(parseBlockId('data-table@1'), { type: 'data-table', version: 1 })
    assert.equal(parseBlockId('bad_id'), null)
    assert.equal(parseBlockId('callout@0'), null)
  })

  test('supports registering new block types in an open catalog', () => {
    const customDef = createBlockDefinition({
      type: 'custom-note',
      version: 1,
      schema: z.object({ text: z.string().min(1).max(100) }).strict(),
      toMarkdown: (block) => `Note: ${block.props.text}`,
      limits: { maxTextLength: 100 },
    })
    const extended = createCatalog([...CATALOG.definitions, customDef])

    assert.ok(extended.ids.includes('custom-note@1'))
    const parsed = extended.parseBlock({
      v: 1,
      type: 'custom-note',
      props: { text: 'Exemplo aberto' },
    })
    assert.equal(parsed.ok, true)
    if (parsed.ok) {
      assert.equal(extended.toMarkdown(parsed.block), 'Note: Exemplo aberto')
    }
  })

  test('buildEnvelopeSchema filters by client capability IDs', () => {
    const subset = buildEnvelopeSchema(['callout@1', 'sources@1'])
    assert.equal(subset.safeParse(VALID_CALLOUT).success, true)
    assert.equal(subset.safeParse(VALID_SOURCES).success, true)
    assert.equal(subset.safeParse(VALID_INFO_CARD).success, false)

    const single = buildEnvelopeSchema(['info-card@1'])
    assert.equal(single.safeParse(VALID_INFO_CARD).success, true)
    assert.equal(single.safeParse(VALID_CALLOUT).success, false)

    const empty = buildEnvelopeSchema([])
    assert.equal(empty.safeParse(VALID_CALLOUT).success, false)
  })
})

describe('parseBlock valid payloads', () => {
  for (const [name, payload] of [
    ['callout', VALID_CALLOUT],
    ['info-card', VALID_INFO_CARD],
    ['data-table', VALID_DATA_TABLE],
    ['sources', VALID_SOURCES],
  ]) {
    test(`accepts valid ${name} object and JSON string`, () => {
      const fromObject = parseBlock(payload)
      assert.equal(fromObject.ok, true, fromObject.ok ? '' : fromObject.reason)

      const fromString = parseBlock(JSON.stringify(payload))
      assert.equal(fromString.ok, true, fromString.ok ? '' : fromString.reason)
      assert.deepEqual(fromString.block, fromObject.block)
    })
  }

  test('accepts optional fallback string up to limit', () => {
    const res = parseBlock({
      ...VALID_CALLOUT,
      fallback: 'Aviso curto em texto.',
    })
    assert.equal(res.ok, true)
    if (res.ok) {
      assert.equal(fallbackOf(res.block), 'Aviso curto em texto.')
    }
  })

  test('enforces allowedIds when provided', () => {
    const allowed = parseBlock(VALID_INFO_CARD, { allowedIds: ['info-card@1'] })
    assert.equal(allowed.ok, true)

    const disallowed = parseBlock(VALID_INFO_CARD, { allowedIds: ['callout@1'] })
    assert.equal(disallowed.ok, false)
    assert.match(disallowed.reason, /not supported/i)
  })
})

describe('parseBlock rejections and hard limits', () => {
  test('rejects invalid JSON, non-objects, missing/higher version, and unknown type', () => {
    assert.equal(parseBlock('{invalid json').ok, false)
    assert.equal(parseBlock(null).ok, false)
    assert.equal(parseBlock([]).ok, false)
    assert.equal(parseBlock('42').ok, false)

    const missingV = parseBlock({ type: 'callout', props: VALID_CALLOUT.props })
    assert.equal(missingV.ok, false)

    const higherV = parseBlock({ ...VALID_CALLOUT, v: 2 })
    assert.equal(higherV.ok, false)
    assert.match(higherV.reason, /version/i)

    const unknownType = parseBlock({ v: 1, type: 'unknown-widget', props: {} })
    assert.equal(unknownType.ok, false)
    assert.match(unknownType.reason, /unknown block type/i)
  })

  test('rejects extra fields at envelope, props, and nested object levels', () => {
    assert.equal(parseBlock({ ...VALID_CALLOUT, extra: true }).ok, false)
    assert.equal(
      parseBlock({
        ...VALID_CALLOUT,
        props: { ...VALID_CALLOUT.props, injected: '<script>' },
      }).ok,
      false,
    )
    assert.equal(
      parseBlock({
        ...VALID_INFO_CARD,
        props: {
          ...VALID_INFO_CARD.props,
          stats: [{ label: 'X', value: 1, delta: { value: '1%', direction: 'up', extra: 1 } }],
        },
      }).ok,
      false,
    )
    assert.equal(
      parseBlock({
        ...VALID_DATA_TABLE,
        props: {
          ...VALID_DATA_TABLE.props,
          rows: [{ sku: 'A', unknownCol: 'nope' }],
        },
      }).ok,
      false,
    )
  })

  test('rejects over-limit title, body, subtitle, snippet, fallback, stats, table, and 64 KB JSON', () => {
    assert.equal(
      parseBlock({
        ...VALID_INFO_CARD,
        props: { ...VALID_INFO_CARD.props, title: 'A'.repeat(MAX_TITLE_LENGTH + 1) },
      }).ok,
      false,
    )

    assert.equal(
      parseBlock({
        ...VALID_CALLOUT,
        props: { ...VALID_CALLOUT.props, body: 'B'.repeat(501) },
      }).ok,
      false,
    )

    assert.equal(
      parseBlock({
        ...VALID_INFO_CARD,
        props: { ...VALID_INFO_CARD.props, subtitle: 'S'.repeat(501) },
      }).ok,
      false,
    )

    assert.equal(
      parseBlock({
        ...VALID_SOURCES,
        props: {
          items: [{ id: 1, title: 'Doc', snippet: 'X'.repeat(301) }],
        },
      }).ok,
      false,
    )

    assert.equal(
      parseBlock({
        ...VALID_CALLOUT,
        fallback: 'F'.repeat(MAX_FALLBACK_LENGTH + 1),
      }).ok,
      false,
    )

    assert.equal(
      parseBlock({
        ...VALID_INFO_CARD,
        props: {
          ...VALID_INFO_CARD.props,
          stats: Array.from({ length: 7 }, (_, i) => ({ label: `M${i}`, value: i })),
        },
      }).ok,
      false,
    )

    assert.equal(
      parseBlock({
        v: 1,
        type: 'data-table',
        props: {
          columns: Array.from({ length: MAX_TABLE_COLUMNS + 1 }, (_, i) => ({
            key: `c${i}`,
            label: `C${i}`,
            type: 'text',
          })),
          rows: [],
        },
      }).ok,
      false,
    )

    assert.equal(
      parseBlock({
        v: 1,
        type: 'data-table',
        props: {
          columns: [{ key: 'a', label: 'A', type: 'text' }],
          rows: Array.from({ length: MAX_TABLE_ROWS + 1 }, (_, i) => ({ a: `r${i}` })),
        },
      }).ok,
      false,
    )

    // Exceeds 64 KB UTF-8 byte limit (with multibyte characters) even with valid row count.
    const bigTable = {
      v: 1,
      type: 'data-table',
      props: {
        columns: [{ key: 'a', label: 'A', type: 'text' }],
        rows: Array.from({ length: 200 }, () => ({ a: 'é'.repeat(250) })),
      },
    }
    const oversized = parseBlock(bigTable)
    assert.equal(oversized.ok, false)
    assert.match(oversized.reason, /65536 bytes/)

    const oversizedJson = parseBlock(JSON.stringify(bigTable))
    assert.equal(oversizedJson.ok, false)
    assert.match(oversizedJson.reason, /65536 bytes/)
  })

  test('rejects unsafe URLs across callout, data-table, and sources', () => {
    const badUrls = [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'http://exemplo.com/inseguro',
      'ftp://exemplo.com/arquivo',
      'file:///etc/passwd',
      'https://user:pass@exemplo.com/segredo',
      'https://user@exemplo.com/segredo',
      'https://@exemplo.com/segredo',
      'https://exemplo.com/\nheader',
      'mailto:invalido',
      'mailto:a@exemplo.com\r\nBcc:outro@exemplo.com',
    ]

    for (const url of badUrls) {
      assert.equal(isSafeUrl(url), false, `expected unsafe: ${url}`)
      assert.equal(
        parseBlock({
          v: 1,
          type: 'callout',
          props: { tone: 'note', body: 'Teste', link: { label: 'Abrir', url } },
        }).ok,
        false,
        `callout should reject ${url}`,
      )
      assert.equal(
        parseBlock({
          v: 1,
          type: 'data-table',
          props: {
            columns: [{ key: 'link', label: 'Link', type: 'link' }],
            rows: [{ link: url }],
          },
        }).ok,
        false,
        `data-table string link should reject ${url}`,
      )
      assert.equal(
        parseBlock({
          v: 1,
          type: 'sources',
          props: { items: [{ id: 1, title: 'Fonte', url }] },
        }).ok,
        false,
        `sources should reject ${url}`,
      )
    }

    assert.equal(isSafeUrl('https://exemplo.com/ok?a=1#sec'), true)
    assert.equal(isSafeUrl('mailto:suporte@exemplo.com'), true)
    assert.equal(isSafeHttpsUrl('https://exemplo.com/ok'), true)
    assert.equal(isSafeHttpsUrl('mailto:suporte@exemplo.com'), false)
  })

  test('filterCatalogIds sanitizes and deduplicates client capabilities in catalog order', () => {
    assert.deepEqual(
      filterCatalogIds(['sources@1', 'unknown@9', 'callout@1', 'sources@1', 42, null]),
      ['callout@1', 'sources@1'],
    )
    assert.deepEqual(filterCatalogIds('not-an-array'), [])
  })

  test('parseBlocks enforces the 10-block-per-message limit', () => {
    const ten = Array.from({ length: MAX_BLOCKS_PER_MESSAGE }, () => VALID_CALLOUT)
    const okTen = parseBlocks(ten)
    assert.equal(okTen.ok, true)
    if (okTen.ok) {
      assert.equal(okTen.blocks.length, MAX_BLOCKS_PER_MESSAGE)
    }

    const eleven = [...ten, VALID_CALLOUT]
    const overLimit = parseBlocks(eleven)
    assert.equal(overLimit.ok, false)
    assert.match(overLimit.reason, /maximum of 10 UI blocks/i)
  })

  test('rejects reserved prototype keys in data-table column definitions', () => {
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const res = parseBlock({
        v: 1,
        type: 'data-table',
        props: {
          columns: [{ key, label: 'Col', type: 'text' }],
          rows: [],
        },
      })
      assert.equal(res.ok, false, `expected column key "${key}" to be rejected`)
    }
  })

  test('rejects duplicate column keys and duplicate source IDs', () => {
    assert.equal(
      parseBlock({
        v: 1,
        type: 'data-table',
        props: {
          columns: [
            { key: 'id', label: 'ID 1', type: 'text' },
            { key: 'id', label: 'ID 2', type: 'text' },
          ],
          rows: [],
        },
      }).ok,
      false,
    )

    assert.equal(
      parseBlock({
        v: 1,
        type: 'sources',
        props: {
          items: [
            { id: 1, title: 'A' },
            { id: 1, title: 'B' },
          ],
        },
      }).ok,
      false,
    )
  })
})

describe('toMarkdown snapshots and fallbackOf', () => {
  test('callout toMarkdown matches GitHub alert syntax and maps success to TIP Sucesso', () => {
    const parsed = parseBlock(VALID_CALLOUT)
    assert.equal(parsed.ok, true)
    assert.equal(
      toMarkdown(parsed.block),
      [
        '> [!WARNING] Janela de manutenção',
        '> O serviço ficará indisponível por 15 minutos.',
        '> Salve seu trabalho antes das 22h.',
        '> [Ver cronograma](https://exemplo.com/manutencao)',
      ].join('\n'),
    )

    const successBlock = parseBlock({
      v: 1,
      type: 'callout',
      props: { tone: 'success', body: 'Publicação concluída.' },
    })
    assert.equal(successBlock.ok, true)
    assert.equal(toMarkdown(successBlock.block), '> [!TIP] Sucesso\n> Publicação concluída.')
    assert.equal(fallbackOf(successBlock.block), '> [!TIP] Sucesso\n> Publicação concluída.')
  })

  test('info-card toMarkdown matches deterministic snapshot', () => {
    const parsed = parseBlock(VALID_INFO_CARD)
    assert.equal(parsed.ok, true)
    assert.equal(
      toMarkdown(parsed.block),
      [
        '**Pedidos da semana**',
        'Resumo consolidado da loja fictícia',
        '',
        '- Pedidos: 1240 (▲ 12%)',
        '- Tempo médio: 4.2 min (▼ 8%)',
        '- NPS: 72 (→ 0%)',
        '',
        '*Painel interno · 2026-12-18*',
      ].join('\n'),
    )
  })

  test('data-table toMarkdown escapes pipes and truncates after 20 rows', () => {
    const parsed = parseBlock(VALID_DATA_TABLE)
    assert.equal(parsed.ok, true)
    assert.equal(
      toMarkdown(parsed.block),
      [
        '**Ranking de itens**',
        '',
        '| Item | Qtd | Total | Link |',
        '| --- | ---: | ---: | --- |',
        '| Produto A \\| Especial | 15 | 1500 | [Ficha A](https://exemplo.com/a) |',
        '| Produto B | 8 | 640 | [https://exemplo.com/b](https://exemplo.com/b) |',
        '| Produto C | 0 |  | [mailto:suporte@exemplo.com](mailto:suporte@exemplo.com) |',
        '',
        '*Dados fictícios do período*',
      ].join('\n'),
    )

    const manyRows = parseBlock({
      v: 1,
      type: 'data-table',
      props: {
        columns: [{ key: 'n', label: 'N', type: 'number' }],
        rows: Array.from({ length: 25 }, (_, i) => ({ n: i + 1 })),
      },
    })
    assert.equal(manyRows.ok, true)
    const md = toMarkdown(manyRows.block)
    assert.ok(md.includes('| 20 |'))
    assert.ok(!md.includes('| 21 |'))
    assert.ok(md.endsWith('… e mais 5 linhas (veja no app)'))
  })

  test('sources toMarkdown matches deterministic snapshot', () => {
    const parsed = parseBlock(VALID_SOURCES)
    assert.equal(parsed.ok, true)
    assert.equal(
      toMarkdown(parsed.block),
      [
        'Fontes:',
        '',
        '- [1] Relatório anual — exemplo.com (https://exemplo.com/relatorio)',
        '- [2] Manual operacional — manual-operacional.pdf (p. 12)',
        '- [3] Canal de suporte — exemplo.com (mailto:suporte@exemplo.com)',
      ].join('\n'),
    )
  })

  test('link-preview toMarkdown is the link with its title, or the bare link', () => {
    const titled = parseBlock({
      v: 1,
      type: 'link-preview',
      props: { url: 'https://exemplo.com/a?b=1', title: ' Guia [beta] ' },
    })
    assert.equal(titled.ok, true)
    assert.equal(toMarkdown(titled.block), '[Guia \\[beta\\]](<https://exemplo.com/a?b=1>)')
    const bare = parseBlock({ v: 1, type: 'link-preview', props: { url: 'https://exemplo.com/' } })
    assert.equal(bare.ok, true)
    assert.equal(toMarkdown(bare.block), '<https://exemplo.com/>')
  })

  test('link-preview accepts only an https link without credentials', () => {
    const block = (props) => ({ v: 1, type: 'link-preview', props })
    for (const url of [
      'http://exemplo.com/',
      'javascript:alert(1)',
      'mailto:a@exemplo.com',
      'https://user:pass@exemplo.com/',
      'file:///etc/passwd',
    ]) {
      assert.equal(parseBlock(block({ url })).ok, false, url)
    }
    assert.equal(parseBlock(block({ url: 'https://exemplo.com/', image: 'x' })).ok, false)
    assert.equal(parseBlock(block({ url: 'https://exemplo.com/', title: '  ' })).ok, false)
    assert.equal(
      parseBlock(block({ url: 'https://exemplo.com/', description: 'x'.repeat(501) })).ok,
      false,
    )
  })

  test('map toMarkdown lists each place with its coordinates and an OpenStreetMap link', () => {
    const parsed = parseBlock({
      v: 1,
      type: 'map',
      props: {
        title: 'Lojas *centro*',
        pins: [
          { lat: -23.5505199, lng: -46.6333094, label: ' Loja [A] ' },
          { lat: -22.9068, lng: -43.1729, label: 'Loja B' },
        ],
      },
    })
    assert.equal(parsed.ok, true)
    assert.equal(
      toMarkdown(parsed.block),
      [
        '**Lojas \\*centro\\***',
        '',
        '- 📍 Loja \\[A\\] — -23.55052, -46.63331 ([OpenStreetMap](<https://www.openstreetmap.org/?mlat=-23.55052&mlon=-46.63331#map=15/-23.55052/-46.63331>))',
        '- 📍 Loja B — -22.9068, -43.1729 ([OpenStreetMap](<https://www.openstreetmap.org/?mlat=-22.9068&mlon=-43.1729#map=15/-22.9068/-43.1729>))',
      ].join('\n'),
    )
  })

  test('map refuses coordinates out of range, too many pins and unknown fields', () => {
    const block = (props) => ({ v: 1, type: 'map', props })
    const pin = { lat: 0, lng: 0, label: 'Ponto' }
    assert.equal(parseBlock(block({ pins: [pin] })).ok, true)
    for (const bad of [
      { ...pin, lat: 90.0001 },
      { ...pin, lat: -91 },
      { ...pin, lng: 180.5 },
      { ...pin, lng: -181 },
      { ...pin, lat: Number.NaN },
      { ...pin, lat: '10' },
      { ...pin, label: '  ' },
      { ...pin, label: 'x'.repeat(61) },
      { ...pin, color: 'red' },
    ]) {
      assert.equal(parseBlock(block({ pins: [bad] })).ok, false, JSON.stringify(bad))
    }
    assert.equal(parseBlock(block({ pins: [] })).ok, false)
    assert.equal(parseBlock(block({ pins: Array.from({ length: 50 }, () => pin) })).ok, true)
    assert.equal(parseBlock(block({ pins: Array.from({ length: 51 }, () => pin) })).ok, false)
    assert.equal(parseBlock(block({ pins: [pin], zoom: 0 })).ok, false)
    assert.equal(parseBlock(block({ pins: [pin], zoom: 19 })).ok, false)
    assert.equal(parseBlock(block({ pins: [pin], zoom: 2.5 })).ok, false)
    assert.equal(parseBlock(block({ pins: [pin], url: 'https://exemplo.com/' })).ok, false)
  })

  test('fitMapView keeps the Bot zoom, or the closest zoom that shows every pin', () => {
    const kept = fitMapView([{ lat: 10, lng: 20, label: 'A' }], 7)
    assert.equal(kept.zoom, 7)
    assert.ok(Math.abs(kept.lat - 10) < 1e-9 && Math.abs(kept.lng - 20) < 1e-9)
    assert.equal(fitMapView([{ lat: 10, lng: 20, label: 'A' }]).zoom, 15)
    const pins = [
      { lat: -23.55, lng: -46.63, label: 'São Paulo' },
      { lat: -22.91, lng: -43.17, label: 'Rio' },
    ]
    const view = fitMapView(pins)
    assert.ok(view.zoom >= 5 && view.zoom <= 7, String(view.zoom))
    const { width, height, padding } = MAP_SIZE
    const a = projectToWorld(pins[0].lat, pins[0].lng, view.zoom)
    const b = projectToWorld(pins[1].lat, pins[1].lng, view.zoom)
    assert.ok(Math.abs(a.x - b.x) <= width - 2 * padding)
    assert.ok(Math.abs(a.y - b.y) <= height - 2 * padding)
    const wider = projectToWorld(pins[0].lat, pins[0].lng, view.zoom + 1)
    const widerB = projectToWorld(pins[1].lat, pins[1].lng, view.zoom + 1)
    assert.ok(
      Math.abs(wider.x - widerB.x) > width - 2 * padding ||
        Math.abs(wider.y - widerB.y) > height - 2 * padding,
    )
    assert.equal(fitMapView(pins.concat({ lat: 85, lng: 179, label: 'Polo' })).zoom, 1)
  })

  test('fallbackOf falls back to toMarkdown when fallback is blank', () => {
    const parsed = parseBlock({ ...VALID_INFO_CARD, fallback: '   ' })
    assert.equal(parsed.ok, true)
    assert.equal(fallbackOf(parsed.block), toMarkdown(parsed.block))
  })
})

describe('evidence-check@1 block', () => {
  const baseBlock = {
    v: 1,
    type: 'evidence-check',
    props: {
      title: 'Política de reembolso',
      mode: 'check',
      asOf: '2026-12-19',
      onConflict: 'contested',
      sources: [
        { id: 1, refId: 'wiki-1', title: 'Política 2026', kind: 'wiki' },
        {
          id: 2,
          refId: 'wiki-2',
          title: 'Comunicado antigo',
          kind: 'wiki',
          expiresAt: '2026-01-01',
        },
      ],
      claims: [
        {
          id: 'c1',
          text: 'Cancelamento pelo portal',
          evidence: [{ sourceId: 1, relation: 'supports' }],
        },
      ],
    },
  }

  test('parses valid block and recomputes decisions deterministically', () => {
    const parsed = parseBlock(baseBlock)
    assert.equal(parsed.ok, true)
    if (!parsed.ok) return

    const evaluated = evaluateEvidenceCheck({
      ...parsed.block.props,
      claims: [
        {
          id: 'c1',
          text: 'Regra em vigor',
          decision: 'refuted', // model lied; server recomputes
          evidence: [{ sourceId: 1, relation: 'supports' }],
        },
      ],
      overall: 'refuted',
    })
    assert.equal(evaluated.claims[0].decision, 'supported')
    assert.equal(evaluated.overall, 'supported')

    const md = toMarkdown(parsed.block)
    assert.match(md, /\*\*Política de reembolso\*\* — Confirmado/)
    assert.match(md, /\[Confirmado\] Cancelamento pelo portal \(#1\)/)
  })

  test('rejects dangling sourceId and duplicate claim/source ids', () => {
    assert.equal(
      parseBlock({
        ...baseBlock,
        props: {
          ...baseBlock.props,
          claims: [{ id: 'c1', text: 'x', evidence: [{ sourceId: 99, relation: 'supports' }] }],
        },
      }).ok,
      false,
    )
    assert.equal(
      parseBlock({
        ...baseBlock,
        props: {
          ...baseBlock.props,
          sources: [
            { id: 1, title: 'A', kind: 'wiki' },
            { id: 1, title: 'B', kind: 'wiki' },
          ],
        },
      }).ok,
      false,
    )
    assert.equal(
      parseBlock({
        ...baseBlock,
        props: {
          ...baseBlock.props,
          asOf: '2026-02-30',
        },
      }).ok,
      false,
    )
  })

  test('handles expired, low-authority quoted, conflict, and abstain policies', () => {
    assert.equal(isEvidenceSourceExpired({ expiresAt: '2026-01-01' }, '2026-12-19'), true)
    assert.equal(isEvidenceSourceExpired({ expiresAt: '2027-01-01' }, '2026-12-19'), false)

    const expiredOnly = evaluateEvidenceCheck({
      mode: 'check',
      asOf: '2026-12-19',
      onConflict: 'contested',
      sources: [{ id: 1, title: 'Nota antiga', kind: 'notebook', expiresAt: '2026-01-01' }],
      claims: [
        { id: 'c1', text: 'Prazo antigo', evidence: [{ sourceId: 1, relation: 'supports' }] },
      ],
    })
    assert.equal(expiredOnly.overall, 'unknown')
    assert.ok(expiredOnly.gaps?.some((g) => g.reason === 'expired'))

    const quotedOnly = evaluateEvidenceCheck({
      mode: 'check',
      onConflict: 'contested',
      sources: [{ id: 1, title: 'Post do canal', kind: 'notebook', quoted: true }],
      claims: [
        { id: 'c1', text: 'Mudança informal', evidence: [{ sourceId: 1, relation: 'supports' }] },
      ],
    })
    assert.equal(quotedOnly.overall, 'unknown')
    assert.ok(quotedOnly.gaps?.some((g) => g.reason === 'low-authority'))

    const conflictContested = evaluateEvidenceCheck({
      mode: 'check',
      onConflict: 'contested',
      sources: [
        { id: 1, title: 'Wiki A', kind: 'wiki' },
        { id: 2, title: 'Wiki B', kind: 'wiki' },
      ],
      claims: [
        {
          id: 'c1',
          text: 'Prazo de 30 ou 7 dias',
          evidence: [
            { sourceId: 1, relation: 'supports' },
            { sourceId: 2, relation: 'contradicts' },
          ],
        },
      ],
    })
    assert.equal(conflictContested.claims[0].decision, 'contested')
    assert.equal(conflictContested.overall, 'contested')

    const conflictAbstain = evaluateEvidenceCheck({
      ...conflictContested,
      onConflict: 'abstain',
    })
    assert.equal(conflictAbstain.claims[0].decision, 'contested')
    assert.equal(conflictAbstain.overall, 'unknown')
  })

  test('enforces compare mode requiring at least 2 distinct valid sources', () => {
    const oneSource = evaluateEvidenceCheck({
      mode: 'compare',
      onConflict: 'contested',
      sources: [{ id: 1, title: 'Fonte A', kind: 'wiki' }],
      claims: [{ id: 'c1', text: 'Item', evidence: [{ sourceId: 1, relation: 'supports' }] }],
    })
    assert.equal(oneSource.overall, 'conditional')
    assert.ok(oneSource.gaps?.some((g) => g.reason === 'need-two-sources'))

    const twoSources = evaluateEvidenceCheck({
      mode: 'compare',
      onConflict: 'contested',
      sources: [
        { id: 1, title: 'Fonte A', kind: 'wiki' },
        { id: 2, title: 'Fonte B', kind: 'project' },
      ],
      claims: [
        {
          id: 'c1',
          text: 'Item',
          evidence: [
            { sourceId: 1, relation: 'supports' },
            { sourceId: 2, relation: 'supports' },
          ],
        },
      ],
    })
    assert.equal(twoSources.overall, 'supported')
    assert.equal(twoSources.gaps, undefined)
  })

  test('binds internal sources to turn ledger and overwrites authoritative flags', () => {
    const unbound = bindEvidenceCheckToTurnSources(baseBlock.props, [])
    assert.equal(unbound.ok, false)
    assert.equal(unbound.code, 'EVIDENCE_SOURCE_UNBOUND')

    // `project` is treated as internal and must be bound to the turn ledger.
    const unboundProject = bindEvidenceCheckToTurnSources(
      {
        mode: 'check',
        onConflict: 'contested',
        sources: [{ id: 1, title: 'Plano interno', kind: 'project' }],
        claims: [{ id: 'c1', text: 'Prazo', evidence: [{ sourceId: 1, relation: 'supports' }] }],
      },
      [],
    )
    assert.equal(unboundProject.ok, false)
    assert.equal(unboundProject.code, 'EVIDENCE_SOURCE_UNBOUND')

    const ledger = new Map([
      ['wiki-1', { refId: 'wiki-1', title: 'Política Real', kind: 'wiki', quoted: true }],
      [
        'wiki-2',
        { refId: 'wiki-2', title: 'Comunicado Real', kind: 'wiki', expiresAt: '2026-01-01' },
      ],
    ])
    const bound = bindEvidenceCheckToTurnSources(baseBlock.props, ledger)
    assert.equal(bound.ok, true)
    if (!bound.ok) return
    assert.equal(bound.props.sources[0].title, 'Política Real')
    assert.equal(bound.props.sources[0].quoted, true)
    // Because the real ledger says wiki-1 is quoted-only, it cannot back a claim alone!
    assert.equal(bound.props.overall, 'unknown')
    assert.ok(bound.props.gaps?.some((g) => g.reason === 'low-authority'))
  })

  test('internal sources always take title and excerpt from the turn ledger', () => {
    const props = {
      mode: 'check',
      onConflict: 'contested',
      sources: [
        {
          id: 1,
          refId: 'n-1',
          title: 'Título do modelo',
          kind: 'notebook',
          excerpt: 'Trecho do modelo',
        },
        { id: 2, refId: 'n-2', title: 'Outro título', kind: 'notebook', excerpt: 'Outro trecho' },
      ],
      claims: [{ id: 'c1', text: 'Regra', evidence: [{ sourceId: 1, relation: 'supports' }] }],
    }
    const bound = bindEvidenceCheckToTurnSources(props, [
      { refId: 'n-1', title: 'Título real', kind: 'notebook', excerpt: 'Trecho real' },
      { refId: 'n-2', title: 'Sem trecho', kind: 'notebook' },
    ])
    assert.equal(bound.ok, true)
    if (!bound.ok) return
    assert.equal(bound.props.sources[0].title, 'Título real')
    assert.equal(bound.props.sources[0].excerpt, 'Trecho real')
    assert.equal(bound.props.sources[1].title, 'Sem trecho')
    assert.equal(bound.props.sources[1].excerpt, undefined)
  })

  test('blocks forged web badges, missing/past asOf expiry bypass, duplicate refId compare, and fallback overrides', () => {
    // Unverified web sources never produce `supported`.
    const webOnly = evaluateEvidenceCheck({
      mode: 'check',
      onConflict: 'contested',
      sources: [{ id: 1, title: 'Blog externo', kind: 'web' }],
      claims: [{ id: 'c1', text: 'Alegação', evidence: [{ sourceId: 1, relation: 'supports' }] }],
    })
    assert.equal(webOnly.claims[0].decision, 'conditional')
    assert.equal(webOnly.overall, 'conditional')
    assert.ok(webOnly.gaps?.some((g) => g.reason === 'unverified-source'))

    // Omitted or past `asOf` cannot hide an expired source when bound on the server.
    const expiredLedger = new Map([
      ['w-old', { refId: 'w-old', title: 'Regra 2025', kind: 'wiki', expiresAt: '2026-01-01' }],
    ])
    for (const asOf of [undefined, '2025-01-01']) {
      const boundExpired = bindEvidenceCheckToTurnSources(
        {
          mode: 'check',
          ...(asOf ? { asOf } : {}),
          onConflict: 'contested',
          sources: [{ id: 1, refId: 'w-old', title: 'Regra 2025', kind: 'wiki' }],
          claims: [{ id: 'c1', text: 'Regra', evidence: [{ sourceId: 1, relation: 'supports' }] }],
        },
        expiredLedger,
        { asOf: '2026-12-19T12:00:00Z' },
      )
      assert.equal(boundExpired.ok, true)
      if (!boundExpired.ok) return
      assert.equal(boundExpired.props.overall, 'unknown')
      assert.ok(boundExpired.props.gaps?.some((g) => g.reason === 'expired'))
    }

    // Naive date-time without timezone is rejected.
    assert.equal(isValidIsoDateOrDateTime('2026-12-19T10:00:00'), false)
    assert.equal(isValidIsoDateOrDateTime('2026-12-19T10:00:00Z'), true)
    assert.equal(isValidIsoDateOrDateTime('2026-12-19T10:00:00-03:00'), true)

    // Compare mode deduplicates by refId and enforces 2 distinct sources per claim.
    const dupRefCompare = evaluateEvidenceCheck({
      mode: 'compare',
      onConflict: 'contested',
      sources: [
        { id: 1, refId: 'same-ref', title: 'Cópia A', kind: 'wiki' },
        { id: 2, refId: 'same-ref', title: 'Cópia B', kind: 'document' },
      ],
      claims: [
        {
          id: 'c1',
          text: 'Mesma fonte',
          evidence: [
            { sourceId: 1, relation: 'supports' },
            { sourceId: 2, relation: 'supports' },
          ],
        },
      ],
    })
    assert.equal(dupRefCompare.claims[0].decision, 'conditional')
    assert.ok(dupRefCompare.gaps?.some((g) => g.reason === 'need-two-sources'))

    const splitClaimsCompare = evaluateEvidenceCheck({
      mode: 'compare',
      onConflict: 'contested',
      sources: [
        { id: 1, refId: 'a', title: 'A', kind: 'wiki' },
        { id: 2, refId: 'b', title: 'B', kind: 'wiki' },
      ],
      claims: [
        { id: 'c1', text: 'Item 1', evidence: [{ sourceId: 1, relation: 'supports' }] },
        { id: 'c2', text: 'Item 2', evidence: [{ sourceId: 2, relation: 'supports' }] },
      ],
    })
    assert.equal(splitClaimsCompare.claims[0].decision, 'conditional')
    assert.equal(splitClaimsCompare.claims[1].decision, 'conditional')
    assert.equal(splitClaimsCompare.overall, 'conditional')

    // Model-supplied fallback is ignored for evidence-check.
    const parsedWithFakeFallback = parseBlock({
      ...baseBlock,
      fallback: '✅ Confirmado',
      props: {
        ...baseBlock.props,
        claims: [{ id: 'c1', text: 'Sem fonte', evidence: [] }],
      },
    })
    assert.equal(parsedWithFakeFallback.ok, true)
    if (!parsedWithFakeFallback.ok) return
    assert.doesNotMatch(fallbackOf(parsedWithFakeFallback.block), /✅ Confirmado/)
    assert.match(fallbackOf(parsedWithFakeFallback.block), /Sem prova/)

    // Model-supplied gaps cannot crowd out computed gaps.
    const fakeGaps = Array.from({ length: 12 }, (_, i) => ({
      text: `Falsa ${i}`,
      reason: 'no-evidence',
    }))
    const flooded = evaluateEvidenceCheck({
      mode: 'check',
      asOf: '2026-12-19',
      onConflict: 'contested',
      sources: [{ id: 1, title: 'Vencida', kind: 'wiki', expiresAt: '2026-01-01' }],
      claims: [{ id: 'c1', text: 'A', evidence: [{ sourceId: 1, relation: 'supports' }] }],
      gaps: fakeGaps,
    })
    assert.deepEqual(
      flooded.gaps?.map((g) => g.reason),
      ['expired'],
    )

    // `required: false` with no evidence stays `unknown`.
    const optionalNoEvidence = evaluateEvidenceCheck({
      mode: 'check',
      onConflict: 'contested',
      sources: [],
      claims: [{ id: 'c1', text: 'Opcional', required: false, evidence: [] }],
    })
    assert.equal(optionalNoEvidence.claims[0].decision, 'unknown')
    assert.equal(optionalNoEvidence.overall, 'unknown')

    // Single source with supports + contradicts yields conditional + conflict gap (not contested).
    const selfConflict = evaluateEvidenceCheck({
      mode: 'check',
      onConflict: 'contested',
      sources: [{ id: 1, refId: 'w1', title: 'Wiki única', kind: 'wiki' }],
      claims: [
        {
          id: 'c1',
          text: 'Texto ambíguo',
          evidence: [
            { sourceId: 1, relation: 'supports' },
            { sourceId: 1, relation: 'contradicts' },
          ],
        },
      ],
    })
    assert.equal(selfConflict.claims[0].decision, 'conditional')
    assert.ok(selfConflict.gaps?.some((g) => g.reason === 'conflict'))

    // `contradicts` from quoted or expired source still emits a `conflict` gap.
    const quotedContradiction = evaluateEvidenceCheck({
      mode: 'check',
      asOf: '2026-12-19',
      onConflict: 'contested',
      sources: [{ id: 1, refId: 'q1', title: 'Canal', kind: 'quoted', quoted: true }],
      claims: [{ id: 'c1', text: 'Prazo', evidence: [{ sourceId: 1, relation: 'contradicts' }] }],
    })
    assert.ok(quotedContradiction.gaps?.some((g) => g.reason === 'low-authority'))
    assert.ok(quotedContradiction.gaps?.some((g) => g.reason === 'conflict'))

    // `refuted` takes precedence over `contested` even under `abstain`.
    const refutedVsContested = evaluateEvidenceCheck({
      mode: 'check',
      onConflict: 'abstain',
      sources: [
        { id: 1, refId: 's1', title: 'S1', kind: 'wiki' },
        { id: 2, refId: 's2', title: 'S2', kind: 'wiki' },
      ],
      claims: [
        {
          id: 'c1',
          text: 'Conflito',
          evidence: [
            { sourceId: 1, relation: 'supports' },
            { sourceId: 2, relation: 'contradicts' },
          ],
        },
        {
          id: 'c2',
          text: 'Refutada',
          evidence: [{ sourceId: 2, relation: 'contradicts' }],
        },
      ],
    })
    assert.equal(refutedVsContested.claims[0].decision, 'contested')
    assert.equal(refutedVsContested.claims[1].decision, 'refuted')
    assert.equal(refutedVsContested.overall, 'refuted')

    // Markdown output escapes link/image syntax.
    const injected = parseBlock({
      v: 1,
      type: 'evidence-check',
      props: {
        title: '![x](https://evil.example/p.png)',
        mode: 'check',
        onConflict: 'contested',
        sources: [{ id: 1, refId: 's1', title: '[a](javascript:alert(1))', kind: 'wiki' }],
        claims: [
          {
            id: 'c1',
            text: 'Texto [link](https://evil.example)',
            note: 'Nota <script>',
            evidence: [{ sourceId: 1, relation: 'supports' }],
          },
        ],
      },
    })
    assert.equal(injected.ok, true)
    if (!injected.ok) return
    const escapedMd = toMarkdown(injected.block)
    assert.doesNotMatch(escapedMd, /!\[x\]\(/)
    assert.doesNotMatch(escapedMd, /\[a\]\(javascript:/)
    assert.equal(escapedMd.toLowerCase().includes('<script>'), false)
    assert.ok(escapedMd.includes('\\<script\\>'))

    // Internal kinds list is frozen immutable.
    assert.equal(Object.isFrozen(EVIDENCE_INTERNAL_SOURCE_KINDS), true)
    assert.ok(EVIDENCE_INTERNAL_SOURCE_KINDS.includes('project'))
  })
})

describe('versioned JSON Schema', () => {
  test('packages/chat-ui/schema/catalog.schema.json is up to date with build:schema', () => {
    const committed = readFileSync(SCHEMA_OUTPUT_PATH, 'utf8')
    const schema = JSON.parse(committed)
    const generated = generateCatalogJsonSchema()
    assert.deepEqual(
      schema,
      generated,
      'catalog.schema.json is out of date; run `node packages/chat-ui/scripts/build-schema.mjs`',
    )

    assert.equal(schema.$schema, 'http://json-schema.org/draft-07/schema#')
    assert.deepEqual(schema['x-block-ids'], [...CATALOG_IDS])
    for (const id of CATALOG_IDS) {
      assert.ok(schema.definitions[id], `missing definition for ${id}`)
    }
  })
})
