import assert from 'node:assert/strict'
import test from 'node:test'

import { SessionConfigSync } from '../../components/agent/panel/sessionConfigSync.ts'
import { applyPreset, available, currentPreset, parsePresets, presetKey } from './presetChoices.ts'

import type { SessionConfigSelection, SessionConfigState } from '../../api/session-config-types.ts'

const pick = { model: 'sol', effort: 'high', fast: 'on' }

function settings(): SessionConfigState {
  return {
    status: 'ready',
    options: [
      {
        kind: 'model',
        id: 'model',
        name: 'Model',
        currentValue: 'luna',
        options: [
          { name: 'Luna', value: 'luna' },
          { name: 'Sol', value: 'sol' },
        ],
      },
      {
        kind: 'effort',
        id: 'reasoning_effort',
        name: 'Effort',
        currentValue: 'low',
        options: [
          { name: 'Low', value: 'low' },
          { name: 'High', value: 'high' },
        ],
      },
      {
        kind: 'fast',
        id: 'fast-mode',
        name: 'Speed',
        currentValue: 'off',
        options: [
          { name: 'Normal', value: 'off' },
          { name: 'Fast', value: 'on' },
        ],
      },
    ],
  }
}

test('personal presets are scoped to this person, team and model connection', () => {
  const keys = new Set([
    presetKey('a', 't.x', 'm'),
    presetKey('b', 't.x', 'm'),
    presetKey('a', 't', 'x.m'),
    presetKey('a', 't.x', 'm2'),
  ])

  assert.equal(keys.size, 4)
  const row = { name: 'Review', pick }

  assert.deepEqual(parsePresets(JSON.stringify([row])), [row])
  for (const extra of [
    { fast: 'other' },
    { model: 'default' },
    { effort: null },
    { permission: 'other' },
  ]) {
    assert.throws(() => parsePresets(JSON.stringify([{ ...row, pick: { ...pick, ...extra } }])))
  }
  assert.throws(() => parsePresets('bad data'))
})

test('only save confirmed settings, resolving defaults and rejecting hidden speed modes', () => {
  const data = settings()

  assert.deepEqual(currentPreset(data), { model: 'luna', effort: 'low', fast: 'off' })
  data.options[1].currentValue = 'default'
  assert.equal(currentPreset(data), undefined)
  data.options[1].options.push({ value: 'default', name: 'Default', description: 'high' })
  assert.equal(currentPreset(data)?.effort, 'high')
  data.options[2].description = 'Faster responses — unavailable'
  assert.equal(available(pick, data), false)
  data.options[0].currentValue = ''
  assert.equal(currentPreset(data), undefined)
  assert.equal(available({ ...pick, effort: 'max' }, settings()), false)
  assert.equal(available({ ...pick, model: 'gone' }, settings()), false)
})

test('a preset resolves a default model by its exact ID or name, regardless of order', () => {
  const data = settings()
  const model = data.options[0]
  const models = [
    { value: 'gpt-5', name: 'GPT-5' },
    { value: 'gpt-5-mini', name: 'GPT-5 Mini' },
  ]

  model.currentValue = 'default'
  for (const description of ['gpt-5-mini', 'GPT-5 Mini']) {
    for (const options of [models, models.toReversed()]) {
      model.options = [{ value: 'default', name: 'Default', description }, ...options]
      assert.equal(currentPreset(data)?.model, 'gpt-5-mini')
    }
  }

  model.options = [
    { value: 'default', name: 'Default', description: 'GPT-5 Mini' },
    ...models,
    { value: 'another-mini', name: 'GPT-5 Mini' },
  ]
  assert.equal(currentPreset(data), undefined)
})

test('model first, then re-read the model-specific controls and confirm every setting', async () => {
  const data = settings()
  const writes: SessionConfigSelection[] = []
  const saved = await applyPreset(
    data,
    pick,
    () => true,
    async (change) => {
      writes.push(change)
      const updated = data.options.find((o) => o.id === change.configId)!

      updated.currentValue = change.value
      data.options[1].id = 'thinking'

      return data
    },
  )

  assert.equal(saved, true)
  assert.deepEqual(writes, [
    { configId: 'model', value: 'sol' },
    { configId: 'thinking', value: 'high' },
    { configId: 'fast-mode', value: 'on' },
  ])
})

test('no fallbacks when a choice disappears, an acknowledgement mismatches, or the session closes', async () => {
  for (const why of ['gone', 'speed', 'other', 'closed', 'busy']) {
    const data = settings()
    let active = true
    const writes: string[] = []
    const ok = await applyPreset(
      data,
      pick,
      () => active,
      async (change) => {
        writes.push(change.configId)
        if (why !== 'other') data.options[0].currentValue = 'sol'
        if (why === 'speed') data.options[2].options.pop()
        if (why === 'gone') data.options[1].options.pop()
        if (why === 'busy') data.status = 'busy'
        if (why === 'closed') active = false

        return data
      },
    )

    assert.equal(ok, false, why)
    assert.deepEqual(writes, ['model'])
  }
})

test('sync blocks a preset during a reply and never queues a partially applied choice', async (t) => {
  let writes = 0
  const sync = new SessionConfigSync({
    read: async () => settings(),
    write: async () => {
      writes++
      throw new Error('lost')
    },
  })
  const stop = sync.start()

  t.after(stop)
  await new Promise((resolve) => setImmediate(resolve))
  sync.setStreaming(true)
  assert.equal(await sync.selectPreset(pick), false)
  assert.equal(writes, 0)
  sync.setStreaming(false)
  await assert.rejects(sync.selectPreset(pick), /lost/)
  assert.equal(sync.getSnapshot().saving, false)
  assert.equal(sync.getSnapshot().queued, undefined)
  assert.equal(writes, 1)
})
