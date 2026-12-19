import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { t } from '../../i18n'

import { EvidenceCheck } from './EvidenceCheck'

import type { EvidenceCheckBlock } from '@mexerica/chat-ui'

const CONFLICT_BLOCK: EvidenceCheckBlock = {
  v: 1,
  type: 'evidence-check',
  props: {
    title: 'Política de reembolso',
    mode: 'compare',
    asOf: '2026-12-19',
    onConflict: 'contested',
    sources: [
      { id: 1, refId: 'w1', title: 'Wiki 2025', kind: 'wiki' },
      { id: 2, refId: 'w2', title: 'Comunicado 2026', kind: 'document' },
    ],
    claims: [
      {
        id: 'c1',
        text: 'Prazo de reembolso é de 30 ou 7 dias',
        note: 'Duas fontes oficiais divergem.',
        evidence: [
          { sourceId: 1, relation: 'supports' },
          { sourceId: 2, relation: 'contradicts' },
        ],
      },
    ],
  },
}

const SINGLE_SOURCE_COMPARE: EvidenceCheckBlock = {
  v: 1,
  type: 'evidence-check',
  props: {
    title: 'Comparação parcial',
    mode: 'compare',
    onConflict: 'contested',
    sources: [{ id: 1, refId: 'w1', title: 'Manual único', kind: 'wiki' }],
    claims: [
      {
        id: 'c1',
        text: 'Entrega em 5 dias úteis',
        evidence: [{ sourceId: 1, relation: 'supports' }],
      },
    ],
  },
}

test('renders conflict badge and review notice even if incoming decision is forged', () => {
  const firstClaim = CONFLICT_BLOCK.props.claims[0]

  if (!firstClaim) throw new Error('missing claim fixture')
  const html = renderToStaticMarkup(
    createElement(EvidenceCheck, {
      block: {
        ...CONFLICT_BLOCK,
        props: {
          ...CONFLICT_BLOCK.props,
          overall: 'supported',
          claims: [{ ...firstClaim, decision: 'supported' }],
        },
      },
    }),
  )

  assert.match(html, /aria-label="Política de reembolso"/)
  assert.ok(html.includes(t('Comparing sources')))
  assert.ok(html.includes(t('In conflict|evidence')))
  assert.match(html, /text-status-danger/)
  assert.ok(html.includes(t('Points to review')))
  assert.ok(html.includes(t('View sources')))
  assert.ok(html.includes(t('Review the sources before treating this as final.')))
})

test('renders compare gap when fewer than 2 distinct sources are present', () => {
  const html = renderToStaticMarkup(createElement(EvidenceCheck, { block: SINGLE_SOURCE_COMPARE }))

  assert.ok(html.includes(t('Conditional|evidence')))
  assert.ok(html.includes(t('Fewer than 2 distinct sources to compare')))
})
