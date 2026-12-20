import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  capabilitySummary,
  choosableModels,
  modelLimit,
  toolTestAllowed,
} from './modelCapabilities.ts'

const openai = { baseUrl: 'https://api.openai.com/v1', protocol: 'openai-chat' } as const
const other = { baseUrl: 'https://openrouter.ai/api/v1', protocol: 'openai-chat' } as const
const azure = {
  baseUrl: 'https://fixture.openai.azure.com/openai/v1',
  protocol: 'openai-chat',
} as const
const before = Date.parse('2026-12-10T12:00:00Z')
const after = Date.parse('2026-12-11T00:00:00Z')

test('a model OpenAI retired is retired only on the official address and after its date', () => {
  assert.equal(modelLimit(openai, 'gpt-5-mini', after), 'retired')
  assert.equal(modelLimit(openai, 'gpt-5-mini-2025-08-07', after), 'retired')
  for (const baseUrl of [
    'https://api.openai.com/v1/',
    'https://api.openai.com/v2',
    'http://api.openai.com/v1',
  ])
    assert.equal(modelLimit({ ...openai, baseUrl }, 'gpt-5-mini', after), undefined)
  for (const model of ['gpt-5', 'gpt-5-2025-08-07', 'gpt-5-mini-2025-08-07'])
    assert.equal(modelLimit(openai, model, after), 'retired', model)
  for (const model of ['gpt-5', 'gpt-5-mini', 'gpt-5.1', 'gpt-5-2026-01-01', 'gpt-5-codex'])
    assert.equal(
      modelLimit(openai, model, before) ?? modelLimit(openai, model + '-x', after),
      undefined,
      model,
    )
  assert.equal(modelLimit(openai, 'gpt-5-mini', before), undefined)
  assert.equal(modelLimit(other, 'gpt-5-mini', after), undefined)
  assert.equal(modelLimit(azure, 'gpt-5-mini', after), undefined)
  assert.equal(modelLimit(openai, 'gpt-5-mini-tts', after), undefined)
  assert.deepEqual(choosableModels(openai, ['gpt-5-mini', 'gpt-6.1-terra'], after), [
    'gpt-6.1-terra',
  ])
  assert.deepEqual(choosableModels(other, ['gpt-5-mini'], after), ['gpt-5-mini'])
})

test('the models that call tools only through Responses are text only on Chat Completions', () => {
  for (const model of [
    'gpt-6.3-astra',
    'gpt-6.2-astra',
    'gpt-6.2-sol',
    'gpt-6.1-sol',
    'gpt-6.1-terra-2026-10-01',
  ])
    assert.equal(modelLimit(openai, model), 'tools-elsewhere', model)
  assert.equal(modelLimit({ ...openai, protocol: 'anthropic-messages' }, 'gpt-6.2-sol'), undefined)
  assert.equal(modelLimit(other, 'openai/gpt-6.2-sol'), undefined)
  assert.equal(modelLimit(openai, 'gpt-6.3-astra-pro'), undefined)
  assert.equal(modelLimit(openai, 'gpt-6-luna'), 'no-reasoning')
  assert.equal(modelLimit(openai, 'gpt-6-sol'), 'no-reasoning')
  assert.equal(modelLimit(other, 'gpt-6-sol'), undefined)
  assert.equal(modelLimit(openai, 'gpt-6-astra'), undefined)
  assert.equal(modelLimit(openai, ''), undefined)
  assert.equal(toolTestAllowed('tools-elsewhere'), false)
  assert.equal(toolTestAllowed('retired'), false)
  assert.equal(toolTestAllowed('no-reasoning'), true)
  assert.equal(toolTestAllowed(undefined), true)
})

test('an account is connected, but no key check confirms its models or tools', () => {
  const summary = capabilitySummary({ via: 'account' })

  assert.equal(summary.connected.level, 'yes')
  assert.equal(summary.model.level, 'unverified')
  assert.equal(summary.tools.level, 'unverified')
})

test('a restricted key is connected with limits, never refused', () => {
  const summary = capabilitySummary({
    via: 'key',
    key: 'restricted',
    list: 'restricted',
    listed: [],
    model: 'gpt-6-nova',
  })

  assert.deepEqual(summary.connected, { level: 'limited', reason: 'key-restricted' })
  assert.deepEqual(summary.model, { level: 'unverified', reason: 'list-restricted' })
  assert.deepEqual(summary.tools, { level: 'unverified', reason: 'not-tested' })
})

test('text alone never claims tools; only a passed tool test does', () => {
  const text = capabilitySummary({
    via: 'key',
    key: 'ok',
    list: 'ok',
    listed: ['vendor/a'],
    model: 'vendor/a',
  })

  assert.equal(text.connected.level, 'yes')
  assert.equal(text.model.level, 'yes')
  assert.deepEqual(text.tools, { level: 'unverified', reason: 'not-tested' })
  const proven = capabilitySummary({ via: 'key', key: 'ok', model: 'vendor/a', tools: 'ok' })

  assert.deepEqual(proven.tools, { level: 'yes', reason: 'proven' })
  assert.deepEqual(proven.model, { level: 'unverified', reason: 'not-checked' })
  const missed = capabilitySummary({
    via: 'key',
    key: 'ok',
    model: 'vendor/a',
    tools: 'unsupported',
  })

  assert.equal(missed.tools.level, 'no')
})

test('tools on a Responses-only model and a retired model are said to be unavailable', () => {
  const route = capabilitySummary({
    via: 'key',
    key: 'ok',
    listed: ['gpt-6.2-sol'],
    model: 'gpt-6.2-sol',
    limit: 'tools-elsewhere',
  })

  assert.equal(route.model.level, 'yes')
  assert.deepEqual(route.tools, { level: 'no', reason: 'route' })
  const retired = capabilitySummary({
    via: 'key',
    key: 'ok',
    model: 'gpt-5-mini',
    limit: 'retired',
  })

  assert.deepEqual(retired.model, { level: 'no', reason: 'retired' })
  assert.deepEqual(retired.tools, { level: 'no', reason: 'retired' })
  const luna = capabilitySummary({
    via: 'key',
    key: 'ok',
    model: 'gpt-6-luna',
    limit: 'no-reasoning',
  })

  assert.equal(luna.tools.level, 'limited')
  assert.deepEqual(
    capabilitySummary({
      via: 'key',
      key: 'ok',
      model: 'gpt-6-luna',
      limit: 'no-reasoning',
      tools: 'ok',
    }).tools,
    { level: 'yes', reason: 'proven-no-reasoning' },
  )
})

test('a refused or unchecked key is never shown as connected', () => {
  assert.equal(capabilitySummary({ via: 'key', key: 'key', model: 'a' }).connected.level, 'no')
  assert.equal(capabilitySummary({ via: 'key', key: 'key', model: 'a' }).tools.level, 'no')
  assert.equal(capabilitySummary({ via: 'key', model: '' }).connected.level, 'unverified')
  assert.equal(
    capabilitySummary({ via: 'key', key: 'unverified', model: '' }).connected.level,
    'unverified',
  )
  assert.equal(
    capabilitySummary({ via: 'key', key: 'checking', model: '' }).connected.level,
    'checking',
  )
})

test('tools blocked by the key permissions keep the key and never claim tools', () => {
  const summary = capabilitySummary({
    via: 'key',
    key: 'ok',
    model: 'gpt-6-nova',
    tools: 'restricted',
  })

  assert.equal(summary.connected.level, 'yes')
  assert.deepEqual(summary.tools, { level: 'limited', reason: 'tools-restricted' })
})
