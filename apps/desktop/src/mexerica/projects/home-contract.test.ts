import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  homeRequest,
  isHomeOperation,
  parseProjectBot,
  parseRules,
} from '../../../shared/mexerica/project-home.ts'

import { parseProjectCapabilities } from './capabilities.ts'
import { parseProject } from './contract.ts'

const P = '11111111-1111-1111-1111-111111111111'
const R = '22222222-2222-2222-2222-222222222222'

test('opening the Bot and saving rules name only the project’s own routes', () => {
  assert.deepEqual(homeRequest('team', { kind: 'openBot', projectId: P, locale: 'pt-BR' }), {
    method: 'POST',
    path: `/teams/team/mexerica-projects/${P}/bot`,
    body: { locale: 'pt-BR' },
  })
  assert.deepEqual(
    homeRequest('team', {
      kind: 'saveRules',
      projectId: P,
      expectedRevision: 3,
      rules: [{ id: R, text: '  Run the tests. ', active: false }],
    }),
    {
      method: 'PATCH',
      path: `/teams/team/mexerica-projects/${P}`,
      body: { expectedRevision: 3, rules: [{ id: R, text: 'Run the tests.', active: false }] },
    },
  )
  assert.equal(isHomeOperation({ kind: 'openBot' }), true)
  assert.equal(isHomeOperation({ kind: 'makeDriveFolder' }), true)
  assert.deepEqual(homeRequest('team', { kind: 'makeDriveFolder', projectId: P }), {
    method: 'POST',
    path: `/teams/team/mexerica-projects/${P}/drive-folder`,
    body: {},
  })
  assert.equal(isHomeOperation({ kind: 'update' }), false)
})

test('a value that is not what it says never becomes a request', () => {
  const rules = (list: unknown[]) => () =>
    homeRequest('team', {
      kind: 'saveRules',
      projectId: P,
      expectedRevision: 1,
      rules: list as never,
    })

  assert.throws(() => homeRequest('team', { kind: 'openBot', projectId: '../bots' }))
  assert.throws(() => homeRequest('a/b', { kind: 'openBot', projectId: P }))
  assert.throws(() => homeRequest('team', { kind: 'openBot', projectId: P, locale: 'x/../y' }))
  assert.throws(rules([{ id: R, text: ' ', active: true }]))
  assert.throws(rules([{ id: R, text: 'x'.repeat(401), active: true }]))
  assert.throws(rules([{ id: R, text: 'x' }]))
  assert.throws(rules(Array.from({ length: 31 }, () => ({ id: R, text: 'x', active: true }))))
})

test('what the server sends is read, and an older one keeps no rules', () => {
  assert.deepEqual(
    parseProjectBot({ sessionId: 'bot-1', name: 'Aurora', avatar: '05', extra: 1 }),
    {
      sessionId: 'bot-1',
      name: 'Aurora',
      avatar: '05',
    },
  )
  assert.equal(parseProjectBot({ name: 'Aurora' }), null)
  assert.deepEqual(parseRules([{ id: R, text: 'Ok', active: true }, { id: R }, null]), [
    { id: R, text: 'Ok', active: true },
  ])
  const old = { id: P, name: 'Aurora', folder: 'Mexerica/aurora', repos: [], revision: 1 }

  assert.equal('rules' in parseProject(old)!, false)
  assert.deepEqual(parseProject({ ...old, rules: [] })?.rules, [])
})

test('the preview and first-request receipt use only validated project and conversation paths', () => {
  assert.deepEqual(homeRequest('team', { kind: 'rulePreview', projectId: P }), {
    method: 'GET',
    path: `/teams/team/mexerica-projects/${P}/rule-receipt/preview`,
  })
  assert.deepEqual(homeRequest('team', { kind: 'ruleReceipt', projectId: P, sessionId: 'job:1' }), {
    method: 'GET',
    path: `/teams/team/mexerica-projects/${P}/rule-receipt/included/job%3A1`,
  })
  assert.throws(() =>
    homeRequest('team', { kind: 'ruleReceipt', projectId: P, sessionId: '../private' }),
  )
})

test('server capabilities keep Wiki decisions, rule expiry and receipts independently advertised', () => {
  const caps = parseProjectCapabilities({
    projects: 1,
    projectDecisions: 1,
    projectDecisionWrites: 1,
    projectRuleExpiry: 1,
    projectRuleReceipt: 1,
    projectWikiPages: 1,
    deliverableHistory: 1,
  })

  assert.equal(caps.projects, true)
  assert.equal(caps.decisions, true)
  assert.equal(caps.decisionWrites, true)
  assert.equal(caps.ruleExpiry, true)
  assert.equal(caps.ruleReceipt, true)
  assert.equal(caps.projectWikiPages, true)
  assert.equal(caps.deliverableHistory, false)
  const old = parseProjectCapabilities(null)

  assert.equal(old.projects, false)
  assert.equal(old.rules, false)
  assert.equal(old.ruleExpiry, undefined)
  assert.equal(old.ruleReceipt, undefined)
  assert.equal(old.projectWikiPages, false)
  assert.equal(old.decisions, undefined)
})
