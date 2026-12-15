import assert from 'node:assert/strict'
import { request } from 'node:http'
import { test } from 'node:test'

import { ChromeBridge } from './bridge.ts'
import { ChromePairing, EXTENSION_ID, EXTENSION_ORIGIN } from './pairing.ts'

import type { PairResponse } from '../../../../src/mexerica/chrome-agent/contract.ts'

const body = (secret: string) => ({
  version: 1,
  extensionId: EXTENSION_ID,
  secret,
  installationId: 'test-installation',
  origins: ['https://example.test'],
})
const waitForPoll = () => new Promise((resolve) => setImmediate(resolve))

function client(
  port: number,
  endpoint: string,
  value: unknown,
  token?: string,
  origin = EXTENSION_ORIGIN,
) {
  return fetch(`http://127.0.0.1:${String(port)}/v1/${endpoint}`, {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(value),
  })
}

test('pairing is atomic, expires, and cancels while local approval is open', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100 })
  const pairing = new ChromePairing()
  const expired = pairing.issue(12345)

  t.mock.timers.setTime(expired.expiresAt)
  assert.equal(await pairing.consume(body(expired.secret), async () => true), undefined)
  const invite = pairing.issue(12345)
  const wrongExtension = { ...body(invite.secret), extensionId: 'other' }

  assert.equal(await pairing.consume(wrongExtension, async () => true), undefined)
  let finish: ((approved: boolean) => void) | undefined
  const approval = new Promise<boolean>((resolve) => {
    finish = resolve
  })
  const first = pairing.consume(body(invite.secret), () => approval)

  assert.equal(await pairing.consume(body(invite.secret), async () => true), undefined)
  pairing.clear()
  finish?.(true)
  assert.equal(await first, undefined)
})

test('loopback bridge binds dynamically and authenticates origin, host, invite and results', async () => {
  const bridge = new ChromeBridge(
    () => {},
    () => {},
  )
  const second = new ChromeBridge(
    () => {},
    () => {},
  )

  try {
    const { port, secret } = await bridge.invite(async () => true)
    const other = await second.invite(async () => true)

    assert.notEqual(port, other.port)
    const wrongOrigin = await client(
      port,
      'pair',
      body(secret),
      undefined,
      `${EXTENSION_ORIGIN}.invalid`,
    )

    assert.equal(wrongOrigin.status, 403)
    assert.equal(wrongOrigin.headers.get('access-control-allow-origin'), null)
    const wrongHost = await new Promise((resolve, reject) => {
      request(
        {
          host: '127.0.0.1',
          port,
          path: '/v1/pair',
          method: 'POST',
          headers: {
            Origin: EXTENSION_ORIGIN,
            Host: `localhost:${String(port)}`,
          },
        },
        (response) => {
          response.resume()
          resolve(response.statusCode)
        },
      )
        .once('error', reject)
        .end()
    })

    assert.equal(wrongHost, 403)
    assert.equal((await client(port, 'poll', { version: 1 })).status, 403)
    assert.equal((await client(port, 'pair', body('bogus'))).status, 403)
    const paired = await client(port, 'pair', body(secret))

    assert.equal(paired.status, 200)
    assert.equal(paired.headers.get('access-control-allow-origin'), EXTENSION_ORIGIN)
    const connection = (await paired.json()) as PairResponse

    assert.equal((await client(port, 'pair', body(secret))).status, 403)
    assert.equal((await client(port, 'event', { version: 1, type: 'stop' }, 'wrong')).status, 403)
    const poll = client(port, 'poll', { version: 1 }, connection.token)

    for (let attempt = 0; !bridge.session && attempt < 30; attempt++) await waitForPoll()
    const session = bridge.session

    assert.ok(session)
    const call = session.command(
      'chrome_open',
      {
        session: 'one',
        turn: 'turn',
        arguments: { url: 'https://example.test/profile' },
      },
      new AbortController().signal,
      () => true,
    )
    const { command } = (await (await poll).json()) as {
      command: { id: string; leaseId: string; sequence: number }
    }
    const result = {
      version: 1,
      id: command.id,
      leaseId: command.leaseId,
      sequence: command.sequence,
      connectionId: connection.connectionId,
      ok: true,
      data: { tab: 'opaque' },
    }

    assert.deepEqual(
      await session.command(
        'chrome_list_tabs',
        {
          session: 'other',
          turn: 'turn',
        },
        new AbortController().signal,
        () => true,
      ),
      { ok: false, code: 'PROFILE_BUSY' },
    )
    assert.equal(
      (await client(port, 'result', { ...result, sequence: 0 }, connection.token)).status,
      409,
    )
    assert.equal((await client(port, 'result', result, connection.token)).status, 204)
    assert.deepEqual(await call, { ok: true, data: { tab: 'opaque' } })
    assert.equal((await client(port, 'result', result, connection.token)).status, 409)
    const pending = client(port, 'poll', { version: 1 }, connection.token)

    bridge.disconnect()
    const ended = await pending

    assert.ok([200, 403].includes(ended.status))
    assert.equal(bridge.session, undefined)
  } finally {
    bridge.close()
    second.close()
  }
})

test('oversized and invalid bridge requests are rejected', async () => {
  const bridge = new ChromeBridge(
    () => {},
    () => {},
  )

  try {
    const { port, secret } = await bridge.invite(async () => true)

    assert.equal(
      (await client(port, 'pair', { ...body(secret), padding: 'x'.repeat(256 * 1024) })).status,
      400,
    )
    const invalid = await fetch(`http://127.0.0.1:${String(port)}/v1/pair`, {
      method: 'POST',
      headers: { Origin: EXTENSION_ORIGIN, 'Content-Type': 'application/json' },
      body: '{',
    })

    assert.equal(invalid.status, 400)
    assert.equal((await client(port, 'pair', body(secret))).status, 200)
  } finally {
    bridge.close()
  }
})
