import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'

import { createTerminalKeyRelay, NO_AI, targetOf, TURN_HEADER } from './relay.ts'

import type { IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { TestContext } from 'node:test'

const TURN = 'a'.repeat(32)
const SECRET = 'sk-real'

async function setup(t: TestContext, answer?: Parameters<typeof createServer>[1]) {
  const seen: { url?: string; headers: IncomingHttpHeaders; body: string }[] = []
  const provider = createServer((req, res) => {
    let body = ''

    req.on('data', (chunk) => {
      body += String(chunk)
    })
    req.on('end', () => {
      seen.push({ url: req.url, headers: req.headers, body })
      if (answer) return answer(req, res)
      res.end('ok')
    })
  })

  await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve))
  const open = new Set([TURN])
  const relay = createTerminalKeyRelay({ may: (turn) => Promise.resolve(open.has(turn)) })
  const base = `http://127.0.0.1:${String((provider.address() as AddressInfo).port)}/v1`
  const held = await relay.hold({ upstreams: { codex: { base, key: SECRET } } })

  t.after(() => {
    relay.close()
    provider.close()
    provider.closeAllConnections()
  })
  const ask = (headers: Record<string, string> = {}, path = '/codex/responses') =>
    fetch(held.url + path, {
      method: 'POST',
      body: '{"a":1}',
      redirect: 'manual',
      headers: { authorization: `Bearer ${held.key}`, [TURN_HEADER]: TURN, ...headers },
    })

  return { ask, held, open, relay, seen }
}

test("the owner's turn reaches the terminal's address with its key", async (t) => {
  const { ask, held, seen } = await setup(t)

  assert.equal(await (await ask()).text(), 'ok')
  assert.equal(seen[0]?.url, '/v1/responses')
  assert.equal(seen[0]?.headers.authorization, `Bearer ${SECRET}`)
  assert.equal(seen[0]?.headers[TURN_HEADER], undefined)
  assert.equal(seen[0]?.body, '{"a":1}')
  assert.ok(!JSON.stringify(seen).includes(held.key))
})

test('any other turn, or none, spends nothing', async (t) => {
  const { ask, open, seen } = await setup(t)

  for (const turn of ['b'.repeat(32), '', `/x/${TURN}`]) {
    const refused = await ask({ [TURN_HEADER]: turn })

    // 401 and 403 would read as this computer's sign-in being refused.
    assert.equal(refused.status, 400)
    assert.match(await refused.text(), new RegExp(NO_AI, 'u'))
  }
  open.clear()
  assert.equal((await ask()).status, 400)
  assert.equal(seen.length, 0)
})

test('an unknown or ended relay key is refused', async (t) => {
  const { ask, held, seen } = await setup(t)

  assert.equal((await ask({ authorization: `Bearer mxt_${'x'.repeat(43)}` })).status, 400)
  assert.equal((await ask({ authorization: 'nothing' })).status, 400)
  held.release()
  assert.equal((await ask()).status, 400)
  assert.equal(seen.length, 0)
})

test('the key goes nowhere but under its own address', async (t) => {
  const { ask, seen } = await setup(t, (_req, res) => {
    res.writeHead(302, { location: 'https://elsewhere.example/' })
    res.end()
  })

  assert.equal((await ask()).status, 502)
  assert.equal(seen.length, 1)
  assert.equal((await ask({}, '/other/responses')).status, 404)
  assert.equal((await ask({}, '/__proto__/responses')).status, 404)
  assert.equal((await ask({}, '/codex/%2e%2e/admin')).status, 404)
  assert.equal(seen.length, 1)
  const upstream = { base: 'https://house.example/api/v1', key: 'k', query: { v: '2' } }

  assert.equal(
    targetOf(upstream, '/v1/models?x=1')?.href,
    'https://house.example/api/v1/models?x=1&v=2',
  )
  assert.equal(targetOf(upstream, '//evil.example/x')?.host, 'house.example')
  assert.equal(targetOf(upstream, '/../../x'), undefined)
})

test('stopping the agent ends the request it was making', async (t) => {
  const { ask, held } = await setup(t, (_req, res) => {
    res.write('part')
  })
  const reply = await ask()

  held.release()
  await assert.rejects(reply.text())
})
