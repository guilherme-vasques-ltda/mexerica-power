import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  readSummarySettings,
  saveSummarySettings,
  summaryPreparationCycle,
} from './background-summary-settings.ts'
import { BackgroundSummaries } from './background-summary.ts'

test('local consent survives a reopen, but cannot cross tabs, teams, models or connections', (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'background-summary-'))

  t.after(() => rmSync(folder, { force: true, recursive: true }))
  const scope = { team: 'demo', chat: 'violet', model: 'model-a', revision: 'connection-a' }
  const limits = { prepareAt: 150_000, applyAt: 300_000 }

  assert.equal(readSummarySettings(folder, scope), null)
  const cycle = summaryPreparationCycle(folder, scope)

  assert.equal(cycle.claim(), false)
  saveSummarySettings(folder, scope, limits)
  assert.deepEqual(readSummarySettings(folder, { ...scope }), limits)
  assert.equal(cycle.claim(), true)
  assert.equal(summaryPreparationCycle(folder, { ...scope }).claim(), false)

  for (const change of [
    { team: 'other-team' },
    { chat: 'other-tab' },
    { model: 'model-b' },
    { revision: 'connection-b' },
  ])
    assert.equal(readSummarySettings(folder, { ...scope, ...change }), null)

  saveSummarySettings(folder, scope, null)
  assert.equal(readSummarySettings(folder, { ...scope }), null)
  saveSummarySettings(folder, scope, limits)
  assert.equal(cycle.claim(), false)
  cycle.reset()
  assert.equal(cycle.claim(), true)
})

test('a longer conversation after reopening does not pay again until a new growth cycle', async (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'background-summary-'))

  t.after(() => rmSync(folder, { force: true, recursive: true }))
  const scope = { team: 'demo', chat: 'violet', model: 'model-a', revision: 'connection-a' }
  const limits = { prepareAt: 150_000, applyAt: 300_000 }
  const send = t.mock.fn(() => Promise.resolve(undefined))
  const account = new AbortController()
  const tick = () => new Promise<void>((resolve) => setImmediate(resolve))
  const reading = (used: number, length: number) => ({
    used,
    nativeAt: 380_000,
    nativeCompacted: false,
    usedPrepared: false,
    source: { authority: 'fixture', digest: String(length), key: 'fixture', input: [], length },
  })
  const turn = (summaries: BackgroundSummaries, epoch: string) =>
    summaries.turn(
      scope.chat,
      epoch,
      limits,
      scope.model,
      () => Promise.resolve(null),
      account.signal,
      summaryPreparationCycle(folder, scope),
    )

  saveSummarySettings(folder, scope, limits)
  const original = new BackgroundSummaries(send)

  turn(original, 'original').finish(reading(149_000, 8))
  turn(original, 'original').finish(reading(151_000, 10))
  await tick()
  assert.equal(send.mock.callCount(), 1)
  original.clear()

  const reopened = new BackgroundSummaries(send)

  turn(reopened, 'reopened').finish(reading(155_000, 12))
  turn(reopened, 'reopened').finish(reading(160_000, 14))
  await tick()
  assert.equal(send.mock.callCount(), 1)
  reopened.clear()

  const below = new BackgroundSummaries(send)

  turn(below, 'below').finish(reading(149_000, 16))
  turn(below, 'below').finish(reading(151_000, 18))
  await tick()
  assert.equal(send.mock.callCount(), 2)
})
