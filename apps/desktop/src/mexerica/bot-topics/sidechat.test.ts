import assert from 'node:assert/strict'
import test from 'node:test'

import { resolveSidechatModel, sidechatTask } from './sidechat.ts'

import type { ModelChoice } from './sidechat.ts'

const model = (runtimeId: string, modelId: string, name: string): ModelChoice => ({
  runtimeId,
  modelId,
  name,
  place: runtimeId,
})
const opus55 = model('claude-laptop', 'claude-opus-5-5', 'Claude Opus 5.5')
const opus5 = model('claude-laptop', 'claude-opus-5', 'Claude Opus 5')
const sonnet = model('claude-laptop', 'claude-sonnet-5-5', 'Claude Sonnet 5.5')
const opus55Cloud = model('claude-cloud', 'claude-opus-5-5', 'Claude Opus 5.5')
const gpt = model('codex-laptop', 'gpt-6.2-sol', 'GPT 6.2 Sol')

test('only the command at the start is /sidechat, and its task is what follows', () => {
  assert.equal(sidechatTask('/sidechat rode a análise XYZ'), 'rode a análise XYZ')
  assert.equal(sidechatTask('  /SIDECHAT  '), '')
  assert.equal(sidechatTask('/sidechatty oi'), null)
  assert.equal(sidechatTask('fale do /sidechat'), null)
})

test('the longest model name written wins: Opus 5.5 over Opus 5', () => {
  assert.deepEqual(
    resolveSidechatModel('rode com o Opus 5.5 uma análise XYZ', [opus5, opus55, sonnet]),
    { kind: 'resolved', choice: opus55 },
  )
  assert.deepEqual(resolveSidechatModel('use o opus 5 agora', [opus5, opus55]), {
    kind: 'resolved',
    choice: opus5,
  })
})

test('the same model on two connections is asked for, never picked', () => {
  assert.deepEqual(resolveSidechatModel('com o Opus 5.5', [opus55, opus55Cloud, gpt]), {
    kind: 'ask',
    reason: 'ambiguous',
    candidates: [opus55, opus55Cloud],
  })
})

test('a version no connection offers is asked for, never swapped for its nearest kin', () => {
  assert.deepEqual(resolveSidechatModel('rode com o Opus 5.5', [opus5, gpt]), {
    kind: 'ask',
    reason: 'unavailable',
    candidates: [opus5],
  })
  assert.deepEqual(resolveSidechatModel('use o Gemini para isto', [opus5, gpt]), {
    kind: 'ask',
    reason: 'unavailable',
    candidates: [opus5, gpt],
  })
})

test('no model named runs on the Bot own model; a family alone resolves only when it is one', () => {
  assert.deepEqual(resolveSidechatModel('resuma a reunião fictícia', [opus55, gpt]), {
    kind: 'default',
  })
  assert.deepEqual(resolveSidechatModel('com o sonnet', [opus55, sonnet, gpt]), {
    kind: 'resolved',
    choice: sonnet,
  })
  assert.deepEqual(resolveSidechatModel('com o claude', [opus55, sonnet]), {
    kind: 'ask',
    reason: 'ambiguous',
    candidates: [opus55, sonnet],
  })
})
