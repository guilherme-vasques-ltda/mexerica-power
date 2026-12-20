import assert from 'node:assert/strict'
import test from 'node:test'

import type { RuntimeQuotaWindow } from '../types/runtime.ts'

Object.assign(globalThis, {
  window: { addEventListener: () => undefined },
  localStorage: { getItem: (key: string) => (key === 'nuphos.locale' ? 'pt-BR' : null) },
})

const { quotaWindowLabel, quotaWindowLine } = await import('./runtimeQuota.ts')

const window = (label: string): RuntimeQuotaWindow => ({
  id: label,
  label,
  usedPercent: 42,
  resetsAt: null,
})

test('the server’s window names read in the app’s language, a model’s name as it is', () => {
  assert.equal(quotaWindowLabel(window('5-hour')), '5 horas')
  assert.equal(quotaWindowLabel(window('Weekly')), 'Semanal')
  assert.equal(quotaWindowLabel(window('Weekly · Opus')), 'Semanal · Opus')
  assert.equal(quotaWindowLabel(window('Gemini · 5-hour')), 'Gemini · 5 horas')
  assert.equal(quotaWindowLabel(window('Monthly')), 'Mensal')
  assert.equal(quotaWindowLabel(window('Primary')), 'Primary')
  assert.doesNotMatch(quotaWindowLine(window('5-hour'), new Date()), /5-hour/u)
})
