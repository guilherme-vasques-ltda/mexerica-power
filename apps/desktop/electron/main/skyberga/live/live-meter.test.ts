// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseDuplexUsage } from './duplex-usage.ts'
import { createLiveMeter } from './live-meter.ts'

import type { LiveConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'

const duplex: LiveConfig = {
  provider: 'gemini_duplex',
  credentialSource: 'byok',
  voiceEnabled: true,
  videoEnabled: true,
  maxFps: 1,
}

test('Duplex uses mutually exclusive billed seconds and cumulative text, cache and thoughts', (t) => {
  let now = 0
  const meter = createLiveMeter(() => now)

  t.after(meter.reset)
  meter.air(duplex, (reason) => assert.equal(reason, null))
  now = 19_000
  const usage = {
    audioSeconds: 12,
    videoSeconds: 4,
    input: 1000,
    cached: 200,
    output: 100,
    thought: 200,
  }

  meter.duplexUsage(usage, false)
  meter.duplexUsage({ audioSeconds: 12 }, false)
  meter.duplexUsage(usage, false)
  meter.duplexUsage({ audioSeconds: 10, thought: 100 }, false)
  assert.equal(meter.metrics().spentMicroUsd, 33_715)
  meter.duplexUsage(usage, true)
  meter.land()
  assert.deepEqual(meter.metrics(), {
    liveMs: 19_000,
    spentMicroUsd: 28_465,
    capMicroUsd: 1_000_000,
  })
})

test('Duplex reserves spend before the cap even when nobody talks', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let now = 0
  const meter = createLiveMeter(
    () => now,
    () => 10,
  )
  const reasons: unknown[] = []

  t.after(meter.reset)
  meter.air(duplex, (reason) => reasons.push(reason))
  now = 15_000
  meter.duplexUsage({ audioSeconds: 15, thought: 500 }, false)
  t.mock.timers.tick(1000)
  assert.equal(reasons.at(-1), null)
  now = 18_000
  meter.duplexUsage({ audioSeconds: 18, thought: 5000 }, false)
  t.mock.timers.tick(1000)
  assert.equal(reasons.at(-1), 'cost_cap')
  assert.ok(meter.metrics().spentMicroUsd < meter.metrics().capMicroUsd)
})

test('missing or repeated usage cannot keep an unmetered Duplex stream open', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let now = 0
  const meter = createLiveMeter(() => now)
  const reasons: unknown[] = []

  t.after(meter.reset)
  meter.air(duplex, (reason) => reasons.push(reason))
  now = 15_000
  meter.duplexUsage({ audioSeconds: 15 }, false)
  now = 30_000
  meter.duplexUsage({ audioSeconds: 15 }, false)
  t.mock.timers.tick(1000)
  assert.equal(reasons.at(-1), null)
  now = 41_000
  t.mock.timers.tick(1000)
  assert.equal(reasons.at(-1), 'provider_disconnected')
  assert.ok(meter.metrics().spentMicroUsd > 0)
})

test('reported audio tokens are not billed again as reasoning text', () => {
  assert.deepEqual(
    parseDuplexUsage({
      total_audio_seconds: 11.5,
      total_input_tokens: 1500,
      input_tokens_by_modality: [
        { modality: 'audio', tokens: 1400 },
        { modality: 'text', tokens: 100 },
      ],
      total_output_tokens: 1500,
      output_tokens_by_modality: [{ modality: 'audio', tokens: 1500 }],
      total_thought_tokens: 50,
    }),
    { audioSeconds: 11.5, input: 100, output: 0, thought: 50 },
  )
})
