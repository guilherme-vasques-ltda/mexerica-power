import assert from 'node:assert/strict'
import { test } from 'node:test'

import { groupModelChoices, TOKEN_PASS_GROUP_ID } from './modelChoiceGroups.ts'

import type { ModelChoice, ModelChoiceLabels, ModelChoiceGroup } from './modelChoiceGroups.ts'

const labels: ModelChoiceLabels = {
  model: 'Model',
  older: 'More models',
  other: 'Other models',
  tokenPass: 'Vercel Token Pass',
}

const v = (id: string): ModelChoice => ({
  value: `vercel-ai-gateway/${id}`,
  name: `Vercel AI Gateway/${id}`,
})
const bare = (id: string): ModelChoice => ({
  value: id,
  name: `Vercel AI Gateway/${id}`,
})
const other = (provider: string, id: string): ModelChoice => ({
  value: `${provider.toLowerCase()}/${id}`,
  name: `${provider}/${id}`,
})

const pass = [
  v('zai/glm-5.3'),
  v('deepseek/deepseek-v4.1-flash'),
  v('amazon/ergo-1.0'),
  bare('moonshotai/kimi-k3'),
]
const normal = [v('openai/gpt-6'), v('meta-llama/llama-5')]
const otherProvider = [other('OpenRouter', 'anthropic/claude-opus'), other('Maritaca AI', 'S5')]

const group = ({
  choices,
  query = '',
  tokenPassOn = true,
  activeProvider = null,
  multipleProviders = false,
}: {
  choices: readonly ModelChoice[]
  query?: string
  tokenPassOn?: boolean
  activeProvider?: string | null
  multipleProviders?: boolean
}): ModelChoiceGroup[] =>
  groupModelChoices({
    choices,
    legacy: new Set(),
    activeProvider,
    multipleProviders,
    query,
    labels,
    tokenPassOn,
  })

const allValues = (groups: ModelChoiceGroup[]) => groups.flatMap((item) => item.items)

test('Token Pass models move to a group before the Vercel AI Gateway groups, never duplicated', () => {
  const groups = group({ choices: [...normal, ...pass, ...otherProvider] })
  const tokenPass = groups.find((item) => item.id === TOKEN_PASS_GROUP_ID)

  assert.ok(tokenPass)
  assert.equal(tokenPass.label, 'Vercel Token Pass')
  assert.deepEqual(
    tokenPass.items,
    pass.map((choice) => choice.value),
  )
  assert.equal(
    groups.findIndex((item) => item.id === TOKEN_PASS_GROUP_ID),
    0,
    'the Token Pass group comes before the Vercel AI Gateway groups',
  )
  const values = allValues(groups)

  assert.equal(new Set(values).size, values.length, 'no value appears in two groups')
  assert.deepEqual(
    values,
    [...pass, ...normal, ...otherProvider].map((choice) => choice.value),
  )
  assert.ok(
    groups
      .filter((item) => item.id !== TOKEN_PASS_GROUP_ID)
      .every((item) => item.items.every((value) => !pass.some((choice) => choice.value === value))),
  )
})

test('searching token pass finds the group with every pass model; a normal model stays in its group', () => {
  const choices = [...normal, ...pass, ...otherProvider]
  const searched = group({ choices, query: 'token pass' })

  assert.deepEqual(
    searched.map((item) => [item.id, item.items]),
    [[TOKEN_PASS_GROUP_ID, pass.map((choice) => choice.value)]],
  )
  const outside = group({ choices, query: 'gpt-6' })

  assert.equal(
    outside.some((item) => item.id === TOKEN_PASS_GROUP_ID),
    false,
  )
  assert.deepEqual(
    outside.map((item) => [item.label, item.items]),
    [['OpenAI', ['vercel-ai-gateway/openai/gpt-6']]],
  )
  const onePass = group({ choices, query: 'glm-5.3' })

  assert.deepEqual(
    onePass.map((item) => [item.id, item.items]),
    [[TOKEN_PASS_GROUP_ID, ['vercel-ai-gateway/zai/glm-5.3']]],
  )
  const otherSearch = group({ choices, query: 'claude-opus' })

  assert.deepEqual(
    otherSearch.map((item) => [item.label, item.items]),
    [['Anthropic', ['openrouter/anthropic/claude-opus']]],
  )
})

test('no pass model or the switch off leaves the normal Vercel groups alone', () => {
  const withoutPass = group({ choices: [...normal, ...otherProvider] })

  assert.equal(
    withoutPass.some((item) => item.id === TOKEN_PASS_GROUP_ID),
    false,
  )
  assert.deepEqual(
    withoutPass.map((item) => item.label),
    ['OpenAI', 'Meta', 'Anthropic', 'Maritaca AI'],
  )
  const off = group({ choices: [...normal, ...pass, ...otherProvider], tokenPassOn: false })

  assert.equal(
    off.some((item) => item.id === TOKEN_PASS_GROUP_ID),
    false,
  )
  assert.deepEqual(
    off.map((item) => item.label),
    ['OpenAI', 'Meta', 'Z.ai', 'DeepSeek', 'Other models', 'Kimi', 'Anthropic', 'Maritaca AI'],
  )
  assert.deepEqual(
    allValues(off),
    [...normal, ...pass, ...otherProvider].map((c) => c.value),
  )
})

test('other providers keep their groups and the provider filter keeps the pass with Vercel', () => {
  const others = [...otherProvider]

  assert.deepEqual(group({ choices: others }), group({ choices: others, tokenPassOn: false }))
  const vercelOnly = group({
    choices: [...normal, ...pass, ...otherProvider],
    activeProvider: 'Vercel AI Gateway',
    multipleProviders: false,
  })

  assert.equal(vercelOnly[0]?.id, TOKEN_PASS_GROUP_ID)
  assert.ok(
    vercelOnly
      .filter((item) => item.id !== TOKEN_PASS_GROUP_ID)
      .every((item) => item.items.every((value) => value.startsWith('vercel-ai-gateway/'))),
  )
  const otherOnly = group({
    choices: [...normal, ...pass, ...otherProvider],
    activeProvider: 'OpenRouter',
    multipleProviders: false,
  })

  assert.equal(
    otherOnly.some((item) => item.id === TOKEN_PASS_GROUP_ID),
    false,
  )
  assert.deepEqual(allValues(otherOnly), ['openrouter/anthropic/claude-opus'])
})

test('a Vercel connection made with a key keeps its Token Pass group', () => {
  const key = (id: string): ModelChoice => ({
    value: `key-vercel-ai-gateway-a1b2c3/${id}`,
    name: `${id} · Vercel AI Gateway`,
  })
  const groups = group({ choices: [key('openai/gpt-6'), key('zai/glm-5.3')] })

  assert.deepEqual(
    groups.map(({ label, items }) => [label, items]),
    [
      ['Vercel Token Pass', ['key-vercel-ai-gateway-a1b2c3/zai/glm-5.3']],
      ['OpenAI', ['key-vercel-ai-gateway-a1b2c3/openai/gpt-6']],
    ],
  )
})
