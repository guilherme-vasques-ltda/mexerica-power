// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseLocalVoiceControl } from './control.ts'
import { evaluateVoiceUtterance, reconcileVoiceCorrection } from './veto.ts'

test('local voice controls match whole phrases only and reject substeps', () => {
  assert.equal(parseLocalVoiceControl('pausa'), 'pause')
  assert.equal(parseLocalVoiceControl('para, por favor!'), 'pause')
  assert.equal(parseLocalVoiceControl('continue.'), 'resume')
  assert.equal(parseLocalVoiceControl('encerrar'), 'stop')
  assert.equal(parseLocalVoiceControl('continua o texto'), null)
  assert.equal(parseLocalVoiceControl('please cancel'), 'cancel')
  assert.equal(parseLocalVoiceControl('limpa a tela'), 'clear')
  assert.equal(parseLocalVoiceControl('clear'), 'clear')

  // Substeps or compound phrases are never local controls.
  assert.equal(parseLocalVoiceControl('cancela o envio'), null)
  assert.equal(parseLocalVoiceControl('pare o download agora'), null)
  assert.equal(parseLocalVoiceControl('não para'), null)
})

test('speech gate vetoes conditionals, negations, questions and internal punctuation', () => {
  assert.deepEqual(evaluateVoiceUtterance('para'), { kind: 'local_control', action: 'pause' })
  assert.deepEqual(evaluateVoiceUtterance('rola para baixo'), {
    kind: 'direct',
    text: 'rola para baixo',
  })

  for (const phrase of [
    'se der clica em Salvar',
    'só depois clica em Salvar',
    'ainda não envia',
    'não clica em Salvar',
    'only if it is ready',
    'wait before clicking',
    "don't press send",
  ]) {
    const res = evaluateVoiceUtterance(phrase)

    assert.equal(res.kind, 'vetoed', phrase)
    if (res.kind === 'vetoed') assert.equal(res.reason, 'conditional_or_negation', phrase)
  }

  assert.deepEqual(evaluateVoiceUtterance('clica em Salvar, Maria'), {
    kind: 'vetoed',
    reason: 'compound_or_punctuation',
  })
  assert.deepEqual(evaluateVoiceUtterance('pode rolar para baixo'), {
    kind: 'vetoed',
    reason: 'question',
  })
  assert.deepEqual(evaluateVoiceUtterance('rola?'), {
    kind: 'vetoed',
    reason: 'question',
  })
})

test('correction markers in pt-BR and en freeze pending actions while reporting dispatched ones honestly', () => {
  const pt = evaluateVoiceUtterance('na verdade, clica em Cancelar')

  assert.equal(pt.kind, 'correction')
  if (pt.kind === 'correction') {
    assert.equal(pt.strippedText, 'clica em Cancelar')
    assert.deepEqual(pt.markers, ['na verdade'])
  }

  const en = evaluateVoiceUtterance('actually click Cancel')

  assert.equal(en.kind, 'correction')
  if (en.kind === 'correction') {
    assert.equal(en.strippedText, 'click Cancel')
    assert.deepEqual(en.markers, ['actually'])
  }

  const otherBtn = evaluateVoiceUtterance('é o outro botão')

  assert.equal(otherBtn.kind, 'correction')

  // Pending actions are invalidated; already-dispatched ones stay untouched with honest notice.
  const reconciled = reconcileVoiceCorrection({
    dispatched: [{ id: 'act-1', label: 'Save' }],
    pending: [
      { id: 'act-2', label: 'Close' },
      { id: 'act-3', label: 'Confirm' },
    ],
  })

  assert.equal(reconciled.keptDispatched.length, 1)
  assert.equal(reconciled.invalidatedPending.length, 2)
  assert.equal(reconciled.needsAlreadyDispatchedNotice, true)

  const noDispatched = reconcileVoiceCorrection({
    dispatched: [],
    pending: [{ id: 'act-2' }],
  })

  assert.equal(noDispatched.needsAlreadyDispatchedNotice, false)
})
