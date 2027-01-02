import { expect, test } from 'bun:test'

import { OpenAbRpcError } from '@/lib/claude-code-preview/openab-acp-errors'
import { SUPPORTED_LANGUAGES } from '@/mexerica/error-copy'

import copy from './copy.json'
import { modelClosed, modelName, triedModels } from './next-model'

import type { SettingsChange } from '@/lib/agent/db/settings-history'

const refused = (text: string) =>
  new OpenAbRpcError(`Internal error: The model provider refused the request: ${text}`, -32603)

test('a model the provider does not serve to the account reads as closed', () => {
  for (const text of [
    'This model models/gemini-2.5-flash-lite is no longer available to new users.',
    'models/gemini-9 is not found for API version v1beta',
    'Project `proj_1` does not have access to model `gpt-9`',
    'You exceeded your current quota. Quota exceeded for metric: free_tier_requests, limit: 0, model: gemini-3-pro',
  ])
    expect(modelClosed(refused(text))).toBe(true)
})

test('a spent allowance, a refused key and any other failure do not', () => {
  for (const text of [
    'You exceeded your current quota. Quota exceeded for metric: free_tier_requests, limit: 20',
    'Invalid API key',
    'The server is overloaded',
  ])
    expect(modelClosed(refused(text))).toBe(false)
})

const change = (via: SettingsChange['via'], to: string) =>
  ({ at: new Date(), actorId: 'x', via, model: { to: { value: to } } }) satisfies SettingsChange

test('only a model nobody chose may be replaced', () => {
  expect(triedModels([change('first_model', 'a'), change('model_closed', 'b')])).toEqual(['a', 'b'])
  expect(triedModels([change('first_model', 'a'), change('picker', 'b')])).toEqual([])
  expect(triedModels([change('new_chat', 'a')])).toEqual([])
  expect(triedModels()).toEqual([])
})

test('every language says both models', () => {
  for (const language of SUPPORTED_LANGUAGES) {
    expect(copy[language]).toContain('{from}')
    expect(copy[language]).toContain('{to}')
  }
})

test('a model is named as the picker names it', () => {
  expect(modelName('DeepSeek / DeepSeek V4 Pro')).toBe('DeepSeek V4 Pro')
  expect(modelName('Gemini 3.5 Flash Lite')).toBe('Gemini 3.5 Flash Lite')
})
