import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'

import type { LocalDiagnosticsEvent } from '../../shared/types/local-diagnostics-types.ts'

const emitter = new EventEmitter()
const invocations: string[] = []

mock.module('electron', {
  namedExports: {
    ipcRenderer: Object.assign(emitter, {
      invoke: (channel: string) => {
        invocations.push(channel)

        return Promise.resolve()
      },
    }),
  },
})

const { localDiagnosticsApi } = await import('./api-local-diagnostics.ts')

test('preload forwards conflict expiry and shares one IPC subscription', () => {
  const first: LocalDiagnosticsEvent[] = []
  const second: LocalDiagnosticsEvent[] = []
  const unsubscribeFirst = localDiagnosticsApi.onLocalDiagnosticsEvent((event) => first.push(event))
  const unsubscribeSecond = localDiagnosticsApi.onLocalDiagnosticsEvent((event) =>
    second.push(event),
  )
  const expired: LocalDiagnosticsEvent = {
    type: 'port-conflict',
    state: {
      revision: 2,
      pressure: { thermal: 'unknown', thermalNotice: null, cpu: [] },
      conflict: null,
      paused: [],
    },
  }

  emitter.emit('local-diagnostics:event', {}, expired)
  assert.deepEqual(first, [expired])
  assert.deepEqual(second, [expired])
  unsubscribeFirst()
  assert.equal(emitter.listenerCount('local-diagnostics:event'), 1)
  unsubscribeSecond()
  assert.equal(emitter.listenerCount('local-diagnostics:event'), 0)
  assert.deepEqual(invocations, ['local-diagnostics:subscribe', 'local-diagnostics:unsubscribe'])
})
