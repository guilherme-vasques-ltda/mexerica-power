// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

mock.module('electron', { namedExports: { BrowserWindow: {}, ipcMain: {} } })
const { cloudAvailability } = await import('./availability.ts')

const check = (request: () => Promise<Response>, connected = () => true) =>
  cloudAvailability({ connected, request, offer: () => undefined })

test('each answer of the server names its own cause', async () => {
  const status = (code: number) => check(async () => new Response(null, { status: code }))

  assert.equal(await status(404), 'not_offered')
  assert.equal(await status(403), 'not_seen')
  assert.equal(await status(409), 'not_seen')
  for (const code of [401, 500, 502, 504]) assert.equal(await status(code), 'unreachable')
  assert.equal(await check(async () => Response.json({ enabled: false })), 'not_offered')
  // Server 0.192.0 answers with these same fields.
  assert.equal(
    await check(async () => Response.json({ enabled: true, cloud: false, liveProviders: [] })),
    'ready',
  )
})

test('a computer that is offline never asks the server; one that drops midway says so', async () => {
  let asked = 0
  let online = false
  const lost = () => {
    asked++
    online = false

    return Promise.reject(new TypeError('Fixture network down'))
  }

  assert.equal(await check(lost, () => online), 'offline')
  assert.equal(asked, 0)
  online = true
  assert.equal(await check(lost, () => online), 'offline')
  assert.equal(asked, 1)
  assert.equal(
    await check(() => Promise.reject(new DOMException('', 'TimeoutError'))),
    'unreachable',
  )
})
