// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { setTimeout } from 'node:timers/promises'

import { agentEnv } from '../image/acp-shim.mjs'
import {
  openCodePermissions,
  openCodeCompatibleSession,
  openCodeRefusal,
  openCodeStatusRefusal,
  openCodeSessionConfig,
} from '../image/opencode-session.mjs'

test('a free-tier retry for the requested session returns its message', () => {
  const status = {
    ses_a: { type: 'retry', message: 'Free usage exceeded', action: { reason: 'free_tier_limit' } },
  }

  assert.equal(openCodeStatusRefusal(status, 'ses_a'), 'Free usage exceeded')
  assert.equal(openCodeStatusRefusal(status, 'ses_b'), undefined)
  assert.equal(
    openCodeStatusRefusal(
      { ses_a: { type: 'retry', message: 'Free usage limit reached' } },
      'ses_a',
    ),
    'Free usage limit reached',
  )
})

test('status is read over loopback with authentication and scoped to the session', async () => {
  const server = createServer((request, response) => {
    assert.equal(request.url, '/session/status?directory=%2Ftmp%2Fproject')
    assert.equal(
      request.headers.authorization,
      `Basic ${Buffer.from('opencode:secret').toString('base64')}`,
    )
    response.setHeader('content-type', 'application/json')
    response.end(
      JSON.stringify({
        ses_a: {
          type: 'retry',
          message: 'Free usage exceeded',
          action: { reason: 'free_tier_limit' },
        },
      }),
    )
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const endpoint = { port: server.address().port, password: 'secret' }

    assert.equal(await openCodeRefusal(endpoint, 'ses_a', '/tmp/project'), 'Free usage exceeded')
    assert.equal(await openCodeRefusal(endpoint, 'ses_b', '/tmp/project'), undefined)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('other statuses, retry reasons and malformed responses do not end a turn', () => {
  for (const status of [
    null,
    {},
    {
      ses_a: {
        type: 'busy',
        message: 'Free usage exceeded',
        action: { reason: 'free_tier_limit' },
      },
    },
    { ses_a: { type: 'retry', message: 'Temporary failure', action: { reason: 'network_error' } } },
    { ses_a: { type: 'retry', action: { reason: 'free_tier_limit' } } },
  ])
    assert.equal(openCodeStatusRefusal(status, 'ses_a'), undefined)
})

test('a compatible lease stays open while idle and closes when released', async (t) => {
  const token = 'a'.repeat(43)
  let disconnect
  const closed = new Promise((resolve) => {
    disconnect = resolve
  })
  let dropped = false
  const server = createServer((_request, response) => {
    response.once('close', () => {
      dropped = true
      disconnect()
    })
    response.writeHead(201)
    response.write(`${JSON.stringify({ token })}\n`)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const origin = `http://127.0.0.1:${server.address().port}`
  const lease = await openCodeCompatibleSession(
    JSON.stringify({
      origin,
      control: 'fixture-control',
      protocol: 'openai-chat',
      name: 'Fixture',
      models: ['a'],
    }),
    {},
  )
  await setTimeout(120)
  assert.equal(dropped, false)
  lease.close()
  await closed
})

test('OpenCode never generates a title, and the rest of its config is kept', () => {
  assert.deepEqual(JSON.parse(openCodeSessionConfig({}).OPENCODE_CONFIG_CONTENT), {
    agent: { title: { disable: true } },
  })
  const kept = { model: 'a/b', agent: { build: { temperature: 0.2 }, title: { model: 'a/c' } } }

  assert.deepEqual(
    JSON.parse(
      openCodeSessionConfig({ OPENCODE_CONFIG_CONTENT: JSON.stringify(kept) })
        .OPENCODE_CONFIG_CONTENT,
    ),
    {
      model: 'a/b',
      agent: { build: { temperature: 0.2 }, title: { model: 'a/c', disable: true } },
    },
  )
  // A config OpenCode itself would refuse is left for it to report.
  assert.deepEqual(openCodeSessionConfig({ OPENCODE_CONFIG_CONTENT: '{' }), {})
})

test('the OpenCode agent is started with its title turned off', () => {
  const env = agentEnv('opencode', undefined, {
    HOME: tmpdir(),
    OPENCODE_CONFIG_CONTENT: JSON.stringify({ model: 'a/b' }),
  })

  const config = JSON.parse(env.OPENCODE_CONFIG_CONTENT)

  assert.equal(config.model, 'a/b')
  assert.equal(config.agent.title.disable, true)
  assert.equal(env.OPENCODE_DISABLE_AUTOUPDATE, '1')
  assert.equal(agentEnv('grok', undefined, { HOME: tmpdir() }).OPENCODE_CONFIG_CONTENT, undefined)
})

test('OpenCode asks before a tool of the computer’s desktop, whatever the config before says', () => {
  const env = { OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: { '*': 'allow' } }) }
  const { permission } = JSON.parse(openCodePermissions(env).OPENCODE_CONFIG_CONTENT)

  assert.equal(permission['nuphos-desktop_*'], 'ask')
  assert.ok(
    Object.keys(permission).indexOf('nuphos-desktop_*') > Object.keys(permission).indexOf('*'),
  )
})
