// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createLabelCache, matchExactLabel, validateOcrLabels } from './label-match.ts'

import type { OcrLabel } from './label-match.ts'

const label = (text: string, role?: string, x = 10): OcrLabel => ({
  text,
  ...(role ? { role } : {}),
  rect: { x, y: 20, width: 80, height: 28 },
  windowId: 42,
})

test('matches unique exact label, role hints, quoted literals and NFKC normalization', () => {
  const labels = [label('Salvar', 'AXButton', 10), label('Cancelar', 'AXButton', 100)]

  const hit = matchExactLabel(labels, 'salvar')

  assert.equal(hit.ok, true)
  if (hit.ok) {
    assert.equal(hit.label.text, 'Salvar')
    assert.equal(hit.exactTextMatch, false)
  }

  const quotedExact = matchExactLabel(labels, 'Salvar', { quoted: true })

  assert.equal(quotedExact.ok, true)
  assert.deepEqual(matchExactLabel(labels, 'salvar', { quoted: true }), {
    ok: false,
    error: 'quick_target_missing',
    count: 0,
  })

  // NFKC fullwidth normalization.
  const nfkcHit = matchExactLabel([label('Ｓａｌｖａｒ', 'AXButton')], 'Salvar', { quoted: true })

  assert.equal(nfkcHit.ok, true)
})

test('rejects duplicate labels and accent/case collisions as ambiguous', () => {
  const dup = [label('Salvar', 'AXButton', 10), label('Salvar', 'AXButton', 120)]

  assert.deepEqual(matchExactLabel(dup, 'Salvar'), {
    ok: false,
    error: 'quick_ambiguous',
    count: 2,
  })

  const accentCollision = [label('Ação', 'AXButton', 10), label('Acao', 'AXButton', 120)]

  assert.deepEqual(matchExactLabel(accentCollision, 'Ação'), {
    ok: false,
    error: 'quick_ambiguous',
    count: 2,
  })

  // Role hint disambiguates only when one candidate has that control role.
  const tabAndTitle = [label('Fotos', 'AXStaticText', 10), label('Fotos', 'AXTab', 120)]
  const hinted = matchExactLabel(tabAndTitle, 'Fotos', { roleHint: 'tab' })

  assert.equal(hinted.ok, true)
  if (hinted.ok) assert.equal(hinted.label.role, 'AXTab')
})

test('single-character label clicks only when unique and backed by a control role', () => {
  const buttonPlus = matchExactLabel([label('+', 'AXButton')], '+')

  assert.equal(buttonPlus.ok, true)
  assert.deepEqual(matchExactLabel([label('+', 'AXStaticText')], '+'), {
    ok: false,
    error: 'quick_ambiguous',
    count: 1,
  })
  assert.deepEqual(matchExactLabel([label('X')], 'X'), {
    ok: false,
    error: 'quick_ambiguous',
    count: 1,
  })
})

test('validateOcrLabels rejects malformed, oversized or cross-window payloads', () => {
  const valid = validateOcrLabels(
    [
      {
        text: '  Save  ',
        role: 'AXButton',
        rect: { x: 1, y: 2, width: 40, height: 20 },
        confidence: 0.95,
      },
    ],
    42,
  )

  assert.equal(valid?.length, 1)
  assert.equal(valid?.[0]?.text, 'Save')
  assert.equal(valid?.[0]?.windowId, 42)

  // Over 200 labels rejected.
  const tooMany = Array.from({ length: 201 }, (_, i) => ({
    text: `Btn ${i}`,
    rect: { x: i, y: 0, width: 10, height: 10 },
  }))

  assert.equal(validateOcrLabels(tooMany, 42), null)
  // Over 200 chars rejected.
  assert.equal(
    validateOcrLabels([{ text: 'a'.repeat(201), rect: { x: 0, y: 0, width: 10, height: 10 } }], 42),
    null,
  )
  // Invalid rect rejected.
  assert.equal(
    validateOcrLabels([{ text: 'Save', rect: { x: 0, y: 0, width: -1, height: 10 } }], 42),
    null,
  )
  // Wrong windowId rejected.
  assert.equal(
    validateOcrLabels(
      [{ text: 'Save', windowId: 99, rect: { x: 0, y: 0, width: 10, height: 10 } }],
      42,
    ),
    null,
  )
})

test('label cache stays bound to one observation and invalidates on any interaction', () => {
  const cache = createLabelCache()
  const target = { windowId: 42, appPid: 700, surfaceIdentity: 'win-42' }

  cache.set({ observationId: 'obs-1', ...target, labels: [label('Save', 'AXButton')] })
  assert.equal(cache.get(target)?.observationId, 'obs-1')
  assert.equal(cache.get({ ...target, windowId: 43 }), null)
  cache.invalidate()
  assert.equal(cache.get(target), null)
})
