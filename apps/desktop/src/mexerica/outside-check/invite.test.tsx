import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'

type Shown = { title: string; action: { label: string; onClick: () => void } }

const shown: Shown[] = []
const opened: string[] = []
const stored = new Map([['nuphos.locale', 'en']])
let answers: Record<string, unknown> = {}

mock.module('../../components/ui/toast', () => ({
  toast: {
    info: (title: string, _more: undefined, { action }: { action: Shown['action'] }) =>
      shown.push({ title, action }),
  },
}))
mock.module('../settings-link/openSettings', () => ({
  requestSettingsSection: (section: string) => opened.push(section),
}))
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  },
  window: {
    addEventListener: () => undefined,
    api: {
      mexericaOutsideCheck: ({ kind }: { kind: string }) =>
        kind in answers ? Promise.resolve(answers[kind]) : Promise.reject(new Error('offline')),
    },
  },
})
const { inviteToOutsideCheck } = await import('./invite')
const offer = { outsideCheck: { readsPerDay: 2000 } }

beforeEach(() => {
  shown.length = 0
  opened.length = 0
  stored.clear()
})

test('one line, once, that opens its own settings', async () => {
  answers = { offer, state: { enabled: false, keys: [] } }
  await Promise.all([inviteToOutsideCheck(), inviteToOutsideCheck()])
  await inviteToOutsideCheck()
  assert.equal(shown.length, 1)
  shown[0]?.action.onClick()
  assert.deepEqual(opened, ['account.outsideCheck'])
})

test('nothing for who has it on, on a server without it, or with no answer', async () => {
  for (const next of [
    { offer, state: { enabled: true, keys: [] } },
    { offer: {} },
    { offer },
    {},
  ]) {
    answers = next
    await inviteToOutsideCheck()
  }
  assert.deepEqual(shown, [])
  assert.equal(stored.size, 0)
})
