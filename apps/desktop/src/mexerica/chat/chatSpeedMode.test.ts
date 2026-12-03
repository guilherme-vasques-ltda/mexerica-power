// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chatSpeedMode } from './chatSpeedMode.ts'

import type { SessionConfigOption } from '../../api/session-config-types'

const model: SessionConfigOption = {
  id: 'chosen-model',
  kind: 'model',
  name: 'Model',
  currentValue: 'fixture',
  options: [],
}
const speed = (...values: string[]): SessionConfigOption => ({
  id: 'speed',
  name: 'Speed',
  kind: 'fast',
  currentValue: 'off',
  options: values.map((value) => ({ value, name: value })),
})

test('only confirmed, selectable speed tiers are shown, never Pro', () => {
  for (const [tiers, shown] of [
    [
      ['off', 'on'],
      ['off', 'on'],
    ],
    [
      ['off', 'ultrafast', 'pro'],
      ['off', 'ultrafast'],
    ],
    [
      ['off', 'on', 'ultrafast'],
      ['off', 'on', 'ultrafast'],
    ],
  ]) {
    assert.deepEqual(
      chatSpeedMode(speed(...tiers), model, undefined, 'dormant', false)?.options.map(
        ({ value }) => value,
      ),
      shown,
    )
  }
  assert.equal(chatSpeedMode(speed('off', 'pro'), model, undefined, 'ready', false), undefined)
  assert.equal(chatSpeedMode(speed('on'), model, undefined, 'ready', false), undefined)
  assert.equal(chatSpeedMode(undefined, model, undefined, 'ready', false), undefined)
})

test('restricted, offline, read-only and changing model settings hide speed controls', () => {
  const offered = speed('off', 'on', 'ultrafast')
  const restricted = { ...offered, description: 'Faster responses — requires extra usage' }

  assert.equal(chatSpeedMode(restricted, model, undefined, 'ready', false), undefined)
  assert.equal(chatSpeedMode(offered, model, undefined, 'offline', false), undefined)
  assert.equal(chatSpeedMode(offered, model, undefined, 'ready', true), undefined)
  assert.equal(
    chatSpeedMode(offered, model, [{ configId: model.id, value: 'next' }], 'busy', false),
    undefined,
  )
  assert.deepEqual(
    chatSpeedMode(offered, model, [{ configId: offered.id, value: 'on' }], 'busy', false),
    offered,
  )
})
