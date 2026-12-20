import { afterEach, expect, test } from 'bun:test'

import { mexericaOpenAIAsyncConfig } from './mexerica-openai-async'

const original = process.env.MEXERICA_OPENAI_ASYNC
const legacy = process.env.NUPHOS_OPENAI_ASYNC

afterEach(() => {
  if (original === undefined) delete process.env.MEXERICA_OPENAI_ASYNC
  else process.env.MEXERICA_OPENAI_ASYNC = original
  if (legacy === undefined) delete process.env.NUPHOS_OPENAI_ASYNC
  else process.env.NUPHOS_OPENAI_ASYNC = legacy
})

test('private jobs default on and allow explicit opt-out', () => {
  delete process.env.MEXERICA_OPENAI_ASYNC
  delete process.env.NUPHOS_OPENAI_ASYNC
  expect(mexericaOpenAIAsyncConfig().enabled).toBe(true)
  process.env.MEXERICA_OPENAI_ASYNC = 'false'
  expect(mexericaOpenAIAsyncConfig().enabled).toBe(false)
})
