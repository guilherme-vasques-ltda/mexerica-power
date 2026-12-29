// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import type * as BootConfigModule from './boot-config.ts'

type Listener = (event: unknown, payload: unknown) => void

const listeners = new Map<string, Listener[]>()
let bootConfig: typeof BootConfigModule

before(async () => {
  mock.module('electron', {
    namedExports: {
      ipcRenderer: {
        on: (channel: string, listener: Listener) => {
          const list = listeners.get(channel) ?? []

          list.push(listener)
          listeners.set(channel, list)
        },
      },
    },
  })
  bootConfig = await import('./boot-config.ts')
})

function emit(channel: string, payload: unknown): void {
  for (const listener of listeners.get(channel) ?? []) listener({}, payload)
}

function encodeArg(config: BootConfigModule.PreloadBootConfig): string {
  return `--mexerica-boot=${encodeURIComponent(JSON.stringify(config))}`
}

test('parseBootConfigArg decodes valid args and rejects missing or malformed ones', () => {
  const sample: BootConfigModule.PreloadBootConfig = {
    bootId: 'boot-1',
    rev: 2,
    apiUrl: 'https://custom.mexerica.test',
    sendDiagnostics: false,
  }

  assert.deepEqual(bootConfig.parseBootConfigArg(['--foo', encodeArg(sample)]), sample)
  assert.equal(bootConfig.parseBootConfigArg(['--foo']), null)
  assert.equal(bootConfig.parseBootConfigArg(['--mexerica-boot=%E0%A4%A']), null)
  assert.equal(bootConfig.parseBootConfigArg(['--mexerica-boot=%7B%22apiUrl%22%3A%22%22%7D']), null)
})

test('without a valid boot arg, the preload starts with diagnostics and usage data off', () => {
  const config = bootConfig.resolveInitialBootConfig([], null)

  assert.equal(config.sendDiagnostics, false)
})

test('resolveInitialBootConfig prefers newer sessionStorage only for the same bootId', () => {
  const argCfg: BootConfigModule.PreloadBootConfig = {
    bootId: 'boot-same',
    rev: 1,
    apiUrl: 'https://api.old.test',
    sendDiagnostics: true,
  }
  const newerStored: BootConfigModule.PreloadBootConfig = {
    bootId: 'boot-same',
    rev: 3,
    apiUrl: 'https://api.new.test',
    sendDiagnostics: false,
  }
  const staleStored: BootConfigModule.PreloadBootConfig = {
    bootId: 'boot-same',
    rev: 1,
    apiUrl: 'https://api.stale.test',
    sendDiagnostics: false,
  }
  const otherBootStored: BootConfigModule.PreloadBootConfig = {
    bootId: 'boot-other',
    rev: 9,
    apiUrl: 'https://api.other.test',
    sendDiagnostics: false,
  }

  const fromNewer = bootConfig.resolveInitialBootConfig([encodeArg(argCfg)], {
    getItem: () => JSON.stringify(newerStored),
  })

  assert.deepEqual(fromNewer, newerStored)

  const fromStale = bootConfig.resolveInitialBootConfig([encodeArg(argCfg)], {
    getItem: () => JSON.stringify(staleStored),
  })

  assert.deepEqual(fromStale, argCfg)

  const fromOtherBoot = bootConfig.resolveInitialBootConfig([encodeArg(argCfg)], {
    getItem: () => JSON.stringify(otherBootStored),
  })

  assert.deepEqual(fromOtherBoot, argCfg)
})

test('push IPC updates keep getters synchronized and ignore out-of-order lower revisions', () => {
  emit('app:bootConfigUpdated', {
    bootId: 'boot-live',
    rev: 5,
    apiUrl: 'https://api.live.test',
    sendDiagnostics: false,
  })
  assert.equal(bootConfig.getBootApiUrl(), 'https://api.live.test')
  assert.equal(bootConfig.getBootSendDiagnostics(), false)

  emit('app:bootConfigUpdated', {
    bootId: 'boot-live',
    rev: 4,
    apiUrl: 'https://api.regressed.test',
    sendDiagnostics: true,
  })
  assert.equal(bootConfig.getBootApiUrl(), 'https://api.live.test')
  assert.equal(bootConfig.getBootSendDiagnostics(), false)
})

test('parseBootConfigArg, resolveInitialBootConfig, and IPC push reject invalid rev or empty bootId', () => {
  const validBase: BootConfigModule.PreloadBootConfig = {
    bootId: 'boot-valid',
    rev: 1,
    apiUrl: 'https://api.valid.test',
    sendDiagnostics: true,
  }

  for (const invalid of [
    { ...validBase, rev: -1 },
    { ...validBase, rev: 1.5 },
    { ...validBase, rev: Number.NaN },
    { ...validBase, rev: Number.POSITIVE_INFINITY },
    { ...validBase, bootId: '' },
  ]) {
    assert.equal(bootConfig.parseBootConfigArg([encodeArg(invalid)]), null)
  }

  const fromNegStorage = bootConfig.resolveInitialBootConfig([encodeArg(validBase)], {
    getItem: () => JSON.stringify({ ...validBase, rev: -2, apiUrl: 'https://evil.test' }),
  })

  assert.deepEqual(fromNegStorage, validBase)

  const fromEmptyBootStorage = bootConfig.resolveInitialBootConfig([encodeArg(validBase)], {
    getItem: () =>
      JSON.stringify({ ...validBase, bootId: '', rev: 9, apiUrl: 'https://evil.test' }),
  })

  assert.deepEqual(fromEmptyBootStorage, validBase)

  const writes: string[] = []
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')

  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: () => null,
      setItem: (_key: string, value: string) => {
        writes.push(value)
      },
    },
  })

  try {
    emit('app:bootConfigUpdated', {
      bootId: 'boot-strict',
      rev: 3,
      apiUrl: 'https://api.strict.test',
      sendDiagnostics: false,
    })
    assert.equal(bootConfig.getBootApiUrl(), 'https://api.strict.test')
    assert.equal(writes.length, 1)

    for (const badPush of [
      {
        bootId: 'boot-neg',
        rev: -5,
        apiUrl: 'https://neg.evil.test',
        sendDiagnostics: true,
      },
      {
        bootId: 'boot-strict',
        rev: 4.5,
        apiUrl: 'https://frac.evil.test',
        sendDiagnostics: true,
      },
      {
        bootId: 'boot-strict',
        rev: Number.NaN,
        apiUrl: 'https://nan.evil.test',
        sendDiagnostics: true,
      },
      {
        bootId: 'boot-strict',
        rev: Number.POSITIVE_INFINITY,
        apiUrl: 'https://inf.evil.test',
        sendDiagnostics: true,
      },
      {
        bootId: '',
        rev: 10,
        apiUrl: 'https://empty-id.evil.test',
        sendDiagnostics: true,
      },
    ]) {
      emit('app:bootConfigUpdated', badPush)
    }

    assert.equal(bootConfig.getBootApiUrl(), 'https://api.strict.test')
    assert.equal(bootConfig.getBootSendDiagnostics(), false)
    assert.equal(writes.length, 1)
  } finally {
    if (prevStorage) Object.defineProperty(globalThis, 'sessionStorage', prevStorage)
    else delete (globalThis as { sessionStorage?: unknown }).sessionStorage
  }
})
