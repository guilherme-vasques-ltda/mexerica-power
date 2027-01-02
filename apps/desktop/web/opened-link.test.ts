import assert from 'node:assert/strict'
import { test } from 'node:test'

const PATH = '/teams/6b3800000000000000000001/agent/abc?artifact=x'
const kept = new Map<string, string>()
const addresses: string[] = []

Object.assign(globalThis, {
  location: new URL(`https://web.example.com${PATH}`),
  history: { replaceState: (_s: unknown, _t: string, to: string) => addresses.push(to) },
  sessionStorage: {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  },
})

test('a link waits for the workspace and opens once', async () => {
  const { ipcRenderer } = await import('./electron.ts')

  await import('./opened-link.ts')
  const opened: unknown[] = []

  assert.deepEqual(addresses, ['/'])
  // Another listener, before anyone is signed in, does not use the link up.
  ipcRenderer.send('deep-link:subscriber-ready')
  ipcRenderer.on('deep-link:app-open', (_event, envelope) => {
    const { deliveryId, payload } = envelope as { deliveryId: number; payload: unknown }

    ipcRenderer.send('deep-link:ack', deliveryId)
    opened.push(payload)
  })
  ipcRenderer.send('deep-link:subscriber-ready')
  ipcRenderer.send('deep-link:subscriber-ready')
  assert.deepEqual(opened, [{ url: `https://web.example.com${PATH}`, path: PATH }])
})
