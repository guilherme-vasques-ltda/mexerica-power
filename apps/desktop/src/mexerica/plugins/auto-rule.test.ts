// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { autoUnit, heldText, ruleChanges, ruleReady, stepErrorText } from './auto-rule.ts'
import { pluginRequest } from './request.ts'

import type { Destination, Snapshot } from './contract.ts'

const capy: Destination = {
  id: 'c1',
  name: 'Loja',
  target: { provider: 'capy', project: 'p' },
  detail: '',
  grants: { bento: 'approve', lia: 'status' },
  actions: [],
}
const devin: Destination = { ...capy, id: 'd1', target: { provider: 'devin', project: 'o/r' } }
const rule = { maxSteps: 2, maxPerDay: 5, spendLimit: 10 }

test('an older server never shows the rule: no feature, no unit', () => {
  const old: Pick<Snapshot, 'features' | 'spendUnits'> = { features: ['overview'] }

  assert.equal(autoUnit(old, capy), undefined)
  assert.equal(autoUnit({ features: ['autoDispatch'], spendUnits: {} }, capy), undefined)
  assert.equal(autoUnit(undefined, capy), undefined)
})

test('a newer server: known units show, an unknown one stays hidden', () => {
  const view = {
    features: ['autoDispatch'],
    spendUnits: { capy: 'credits', devin: 'acu', cursor: 'gems' },
  }

  assert.equal(autoUnit(view, capy), 'credits')
  assert.equal(autoUnit(view, devin), 'acu')
  assert.equal(autoUnit(view, { ...capy, target: { provider: 'cursor', project: 'x' } }), undefined)
})

test('a saved rule stays visible and can be turned off after negotiation expires', () => {
  const view = { spendUnits: { capy: 'credits' } }
  const auto = { bento: rule }

  assert.equal(autoUnit(view, capy), undefined)
  assert.equal(autoUnit(view, { ...capy, auto }), 'credits')
  assert.deepEqual(ruleChanges(capy.id, auto, {}, capy.grants), [
    { kind: 'autoDispatch', id: capy.id, botId: 'bento', rule: null },
  ])
})

test('a rule is ready only within its bounds and with a cap', () => {
  assert.equal(ruleReady('credits', rule), true)
  assert.equal(ruleReady('credits', { maxSteps: 2, maxPerDay: 5 }), false)
  assert.equal(ruleReady('credits', { ...rule, maxSteps: 7 }), false)
  assert.equal(ruleReady('credits', { ...rule, maxPerDay: 0 }), false)
  assert.equal(ruleReady('acu', { maxSteps: 1, maxPerDay: 1 }, 4), true)
  assert.equal(ruleReady('acu', { maxSteps: 1, maxPerDay: 1 }), false, 'Devin needs its ACU limit')
})

test('only changed rules of Bots that may send are saved', () => {
  assert.deepEqual(ruleChanges('c1', {}, { bento: rule }, capy.grants), [
    { kind: 'autoDispatch', id: 'c1', botId: 'bento', rule },
  ])
  assert.deepEqual(ruleChanges('c1', { bento: rule }, { bento: rule }, capy.grants), [])
  assert.deepEqual(ruleChanges('c1', { bento: rule }, {}, capy.grants), [
    { kind: 'autoDispatch', id: 'c1', botId: 'bento', rule: null },
  ])
  assert.deepEqual(ruleChanges('c1', {}, { lia: rule }, capy.grants), [], 'status only cannot send')
  assert.deepEqual(
    ruleChanges('c1', { lia: rule }, {}, capy.grants),
    [],
    'losing "send" already drops the rule on the server',
  )
})

test('the reason a plan waits and a stopped step read in the app’s words', () => {
  assert.match(heldText('daily') ?? '', /send limit/)
  assert.match(heldText('untrusted') ?? '', /read text from outside/)
  assert.equal(heldText('no_rule'), undefined)
  assert.equal(heldText(undefined), undefined)
  assert.match(stepErrorText({ errorCode: 'spend_limit', error: 'cru' }) ?? '', /spending cap/)
  assert.match(stepErrorText({ errorCode: 'spend_unread', error: 'cru' }) ?? '', /confirmed/)
  assert.equal(stepErrorText({ error: 'other' }), 'other')
  assert.match(stepErrorText({ status: 'unknown', error: 'cru' }) ?? '', /never sent again/)
  assert.match(stepErrorText({ status: 'unknown', ask: true, error: 'cru' }) ?? '', /Check in/)
})

test('the app’s channel carries the rule to the server, and turning it off too', () => {
  const on = pluginRequest('team', { kind: 'autoDispatch', id: 'c1', botId: 'bento', rule })

  assert.deepEqual(on.body, { kind: 'autoDispatch', id: 'c1', botId: 'bento', rule })
  assert.deepEqual(
    pluginRequest('team', { kind: 'autoDispatch', id: 'c1', botId: 'bento', rule: null }).body,
    { kind: 'autoDispatch', id: 'c1', botId: 'bento', rule: null },
  )
  for (const bad of [
    { ...rule, maxSteps: 7 },
    { ...rule, maxPerDay: 1.5 },
    { ...rule, spendLimit: -1 },
    { ...rule, spendLimit: Number.NaN },
  ])
    assert.throws(() =>
      pluginRequest('team', { kind: 'autoDispatch', id: 'c1', botId: 'bento', rule: bad }),
    )
})
