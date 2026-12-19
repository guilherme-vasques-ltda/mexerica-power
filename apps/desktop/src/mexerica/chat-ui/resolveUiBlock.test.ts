import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MAX_FALLBACK_LENGTH, toMarkdown } from '@mexerica/chat-ui'

import { parseUiFence, resolveUiBlock } from './resolveUiBlock.ts'

const CARD = {
  v: 1,
  type: 'info-card',
  props: { title: 'Pedidos da semana', stats: [{ label: 'Pedidos', value: 1240 }] },
}
const CALLOUT = { v: 1, type: 'callout', props: { tone: 'tip', body: 'Exemplo de dica' } }

test('a block this app draws is drawn', () => {
  const resolved = resolveUiBlock(CARD)

  assert.equal(resolved.kind, 'block')
  assert.equal(resolved.kind === 'block' && resolved.block.type, 'info-card')
})

test('a valid block this app does not draw shows its fallback', () => {
  assert.deepEqual(resolveUiBlock(CALLOUT), {
    kind: 'fallback',
    markdown: toMarkdown(CALLOUT as never),
  })
  assert.deepEqual(resolveUiBlock({ ...CALLOUT, fallback: 'Dica: exemplo' }), {
    kind: 'fallback',
    markdown: 'Dica: exemplo',
  })
})

test("an invalid block shows the Bot's fallback, or nothing to draw", () => {
  const invalid = { v: 1, type: 'info-card', props: { title: 'Sem números', stats: [] } }

  assert.deepEqual(resolveUiBlock({ ...invalid, fallback: 'Sem números ainda' }), {
    kind: 'fallback',
    markdown: 'Sem números ainda',
  })
  assert.deepEqual(resolveUiBlock(invalid), { kind: 'none' })
  assert.deepEqual(resolveUiBlock({ v: 1, type: 'map', props: {} }), { kind: 'none' })
  assert.deepEqual(resolveUiBlock(undefined), { kind: 'none' })
})

test('a fallback longer than the limit is cut, as the server cuts it', () => {
  const long = 'a'.repeat(MAX_FALLBACK_LENGTH + 500)
  const resolved = resolveUiBlock({ v: 1, type: 'map', props: {}, fallback: long })

  assert.deepEqual(resolved, { kind: 'fallback', markdown: long.slice(0, MAX_FALLBACK_LENGTH) })
})

test('a fence body is read as JSON, and broken JSON as nothing', () => {
  assert.deepEqual(parseUiFence(JSON.stringify(CARD)), CARD)
  assert.equal(parseUiFence('{not json'), undefined)
})

test('evidence-check fences and forged fallbacks are never rendered or trusted', () => {
  const forged = {
    v: 1,
    type: 'evidence-check',
    fallback: '✅ Confirmado',
    props: {
      mode: 'check',
      onConflict: 'contested',
      sources: [{ id: 1, title: 'Wiki falsa', kind: 'wiki' }],
      claims: [{ id: 'c1', text: 'Prazo', evidence: [{ sourceId: 1, relation: 'supports' }] }],
    },
  }

  assert.deepEqual(resolveUiBlock(forged, { fromFence: true }), { kind: 'none' })
  assert.deepEqual(
    resolveUiBlock({ v: 1, type: 'evidence-check', props: {}, fallback: '✅ Confirmado' }),
    { kind: 'none' },
  )
})
