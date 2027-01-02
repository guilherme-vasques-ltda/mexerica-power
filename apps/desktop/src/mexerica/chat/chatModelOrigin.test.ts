// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chatModelOrigin, chatModelProvider } from './chatModelOrigin.ts'

test('aggregators group only by explicit known model namespaces', () => {
  assert.equal(chatModelOrigin('OpenRouter', 'openrouter/anthropic/claude-opus'), 'Anthropic')
  assert.equal(chatModelOrigin('OpenRouter', 'openai/gpt-oss:free'), 'OpenAI')
  assert.equal(chatModelOrigin('Together AI', 'together/moonshotai/Kimi-K3'), 'Kimi')
  assert.equal(chatModelOrigin('Vercel AI Gateway', 'vercel-ai-gateway/zai/glm'), 'Z.ai')
  assert.equal(chatModelOrigin('OpenRouter', 'openrouter/claude-opus'), null)
  assert.equal(chatModelOrigin('OpenRouter', 'someone/anthropic/claude-opus'), null)
  assert.equal(chatModelOrigin('OpenRouter', 'unlisted/kimi'), null)
})

test('IA do Mexerica stays one group whatever its route names look like', () => {
  assert.equal(chatModelOrigin('IA do Mexerica', 'mexerica-ai/mexerica'), undefined)
  assert.equal(chatModelOrigin('IA do Mexerica', 'mexerica-ai/deepseek/deepseek-v4'), undefined)
  assert.equal(chatModelOrigin('mexerica-ai', 'openrouter/anthropic/claude-opus'), undefined)
})

test('direct and custom providers retain their own groups', () => {
  assert.equal(chatModelOrigin('Anthropic', 'anthropic/claude-opus'), undefined)
  assert.equal(
    chatModelOrigin('OpenRouter', 'openrouter/anthropic/claude-opus', 'OpenRouter'),
    undefined,
  )
})

test('IA do Mexerica keeps its public name beside a custom provider', () => {
  assert.equal(
    chatModelProvider('mexerica-ai/mexerica', 'mexerica-ai/mexerica', 'my-gateway'),
    'IA do Mexerica',
  )
  assert.equal(chatModelProvider('custom/m', 'custom/m', 'my-gateway'), 'my-gateway')
  assert.equal(
    chatModelProvider('IA do Mexerica/mexerica', 'mexerica-ai/mexerica'),
    'IA do Mexerica',
  )
  assert.equal(chatModelProvider('Anthropic/claude', 'anthropic/claude'), 'Anthropic')
  assert.equal(chatModelProvider('claude', 'claude'), '')
})

test('a connection made with a key is the provider, whoever made the model', () => {
  const value = 'key-groq-2-a1b2c3/openai/gpt-oss'

  assert.equal(chatModelProvider('openai/gpt-oss · Groq 2', value), 'Groq 2')
  assert.equal(chatModelProvider('openai/gpt-oss · Work · Home', value), 'Work · Home')
  assert.equal(chatModelOrigin('Groq 2', value), 'OpenAI')
  assert.equal(chatModelOrigin('Maritaca AI', 'key-maritaca-ai-a1b2c3/S5'), undefined)
})
