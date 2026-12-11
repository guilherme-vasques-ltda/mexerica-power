import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'

import {
  OpenCodeConfigRefusal,
  openCodeAcceptsPure,
  openCodeEffectiveConfig,
} from '../image/mexerica/opencode-v2-config.mjs'
import { openCodeCompatibleSession, readOpenCodeConfig } from '../image/opencode-session.mjs'

const KEY = 'masked-fixture-key'
const ORIGIN = 'http://127.0.0.1:1'

// What the bridge and the session inject today (1.x format), as measured against 2.5.1.
const injected = (permission = { bash: 'deny' }) => ({
  model: 'x/y',
  provider: {
    x: {
      npm: '@ai-sdk/openai-compatible',
      options: { baseURL: ORIGIN, apiKey: KEY },
      models: { y: { name: 'y' } },
    },
  },
  permission,
})

// What `opencode debug config --standalone` 2.5.1 prints for it: the sources it read, with
// the document already normalized to the 2.x schema.
const v2Sources = (info = {}) => [
  { type: 'directory', path: '/home/fixture/.config/opencode' },
  {
    type: 'document',
    info: {
      model: { providerID: 'x', model: 'y' },
      permissions: [{ action: 'shell', resource: '*', effect: 'deny' }],
      providers: {
        x: {
          package: 'aisdk:@ai-sdk/openai-compatible',
          settings: { apiKey: KEY, baseURL: ORIGIN },
          models: { y: { name: 'y' } },
        },
      },
      ...info,
    },
  },
]

const env = (permission) => ({ OPENCODE_CONFIG_CONTENT: JSON.stringify(injected(permission)) })

/** A fake CLI: answers --version and `debug config`, and records the flags it was given. */
const cli = (version, output, calls = []) => {
  const run = async (_file, args) => {
    calls.push(args)
    if (args[0] === '--version') {
      if (version instanceof Error) throw version
      return { stdout: version }
    }
    if (output instanceof Error) throw output
    return { stdout: typeof output === 'string' ? output : JSON.stringify(output) }
  }
  return { run, calls }
}

const read = (version, output, sessionEnv = env(), calls = []) => {
  const fake = cli(version, output, calls)
  return readOpenCodeConfig('opencode', sessionEnv, '/tmp', fake.run)
}

test('only a CLI that reports major version 2 or later goes without --pure', async () => {
  for (const [stdout, accepts] of [
    ['1.14.19\n', true],
    ['opencode v1.3.0', true],
    ['2.5.1\n', false],
    ['opencode 2.5.1 (darwin-arm64)', false],
    ['3.0.0', false],
    ['unknown', true],
    ['', true],
    [new Error('not found'), true],
  ])
    assert.equal(await openCodeAcceptsPure('opencode', {}, cli(stdout).run), accepts)
})

test('1.x is read with --pure and its merged configuration is returned as it is', async () => {
  const calls = []
  const resolved = await read('1.14.19', injected(), env(), calls)

  assert.deepEqual(calls, [['--version'], ['debug', 'config', '--pure']])
  assert.deepEqual(resolved, injected())
})

test('2.x is read with --standalone and its sources become the 1.x shape', async () => {
  const calls = []
  const resolved = await read('2.5.1', v2Sources(), env(), calls)

  assert.deepEqual(calls, [['--version'], ['debug', 'config', '--standalone']])
  assert.equal(resolved.model, 'x/y')
  assert.deepEqual(resolved.provider.x, {
    npm: '@ai-sdk/openai-compatible',
    options: { apiKey: KEY, baseURL: ORIGIN },
    models: { y: { name: 'y' } },
  })
  assert.equal(resolved.providers, undefined)
})

test('an unknown version keeps --pure, and fails closed when the CLI refuses it', async () => {
  const calls = []
  await assert.rejects(
    read('unknown', new Error('Unrecognized flag: --pure'), env(), calls),
    /Could not validate the effective OpenCode configuration/u,
  )
  assert.deepEqual(calls.at(-1), ['debug', 'config', '--pure'])
  // The sources of 2.x are not a 1.x configuration either.
  await assert.rejects(read('unknown', v2Sources()), /Could not validate/u)
})

test('2.x without the injected permissions refuses the session', async () => {
  for (const permissions of [
    undefined,
    [],
    [{ action: 'shell', resource: '*', effect: 'allow' }],
    [
      { action: 'shell', resource: '*', effect: 'deny' },
      { action: '*', resource: '*', effect: 'allow' },
    ],
  ])
    await assert.rejects(
      read('2.5.1', v2Sources({ permissions })),
      (error) =>
        error instanceof OpenCodeConfigRefusal &&
        /does not carry the permissions/u.test(error.message),
    )
})

test('2.x refuses a later rule whose wildcards cover the denial, and only then', async () => {
  const hidden = env({ skill: { secret: 'deny' } })
  const deny = { action: 'skill', resource: 'secret', effect: 'deny' }
  const after = (...rules) => read('2.5.1', v2Sources({ permissions: [deny, ...rules] }), hidden)

  for (const [action, resource, effect] of [
    ['skill', 'sec*', 'allow'],
    ['skill', 's*', 'ask'],
    ['skill', 'secre?', 'allow'],
    ['sk*', 'secret', 'allow'],
    ['s?ill', '*', 'ask'],
    ['*', 'sec*', 'allow'],
    [undefined, 'secret', 'allow'],
    ['skill', undefined, 'allow'],
  ])
    await assert.rejects(after({ action, resource, effect }), /does not carry the permissions/u)
  for (const [action, resource, effect] of [
    ['skill', 'rm*', 'allow'],
    ['skill', 'secrets', 'allow'],
    ['skill', 'se?', 'ask'],
    ['shell', 'sec*', 'allow'],
    ['sh*', '*', 'allow'],
    ['skill', 's*', 'deny'],
    ['*', '*', 'deny'],
  ])
    await after({ action, resource, effect })
  // A denial after the rule that covered it decides again.
  await after({ action: 'skill', resource: 's*', effect: 'allow' }, deny)
})

test('2.x merges its documents in order, the later one deciding', async () => {
  const [directory, document] = v2Sources()
  const user = {
    type: 'document',
    info: { permissions: [{ action: 'shell', resource: '*', effect: 'allow' }], theme: 'dark' },
  }

  const resolved = await read('2.5.1', [directory, user, document])
  assert.equal(resolved.theme, 'dark')
  assert.equal(resolved.permissions.length, 2)
  await assert.rejects(
    read('2.5.1', [directory, document, user]),
    /does not carry the permissions/u,
  )
})

test('the denials of hidden skills are checked by pattern on both versions', async () => {
  const hidden = env({ skill: { '*': 'allow', secret: 'deny' } })
  const rule = (effect) => ({ action: 'skill', resource: 'secret', effect })

  await read('2.5.1', v2Sources({ permissions: [rule('deny')] }), hidden)
  await assert.rejects(read('2.5.1', v2Sources({ permissions: [rule('allow')] }), hidden))
  await read('1.14.19', injected({ skill: { '*': 'allow', secret: 'deny' } }), hidden)
  await assert.rejects(
    read('1.14.19', injected({ skill: { '*': 'allow' } }), hidden),
    /does not carry the permissions/u,
  )
  // 1.x may print a denied key as a pattern map.
  await read('1.14.19', injected({ bash: { '*': 'deny' } }))
  await assert.rejects(read('1.14.19', injected({ bash: 'ask' })), OpenCodeConfigRefusal)
})

test('unexpected output and unreadable sources fail closed, without the key in the error', async () => {
  for (const output of [
    'not json',
    {},
    [],
    [{ type: 'directory', path: '/x' }],
    [{ type: 'document' }],
    [{ type: 'document', info: 'text' }],
    [{ type: 'file', path: '/home/fixture/.local/share/opencode/auth.json' }],
    ['document'],
    v2Sources({ permissions: 'deny' }),
    v2Sources({ providers: [KEY] }),
    v2Sources({ providers: { x: KEY } }),
  ])
    await assert.rejects(read('2.5.1', output), (error) => {
      assert.match(error.message, /Could not validate the effective OpenCode configuration/u)
      assert(!error.message.includes(KEY))
      return true
    })
  for (const output of ['not json', [], 'null', v2Sources()])
    await assert.rejects(read('1.14.19', output), /Could not validate/u)
  assert.throws(() => openCodeEffectiveConfig(v2Sources(), true, { OPENCODE_CONFIG_CONTENT: '{' }))
})

test('the compatible provider check accepts 2.x and refuses an overridden provider', async (t) => {
  const server = createServer((_request, response) => {
    response.writeHead(201)
    response.write(`${JSON.stringify({ token: 'a'.repeat(43) })}\n`)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const origin = `http://127.0.0.1:${server.address().port}`
  const session = await openCodeCompatibleSession(
    JSON.stringify({
      origin,
      control: 'fixture-control',
      protocol: 'openai-chat',
      name: 'Fixture',
      models: ['y'],
    }),
    { OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: { bash: 'deny' } }) },
  )
  t.after(session.close)
  const provider = (changes = {}) => ({
    'nuphos-custom': {
      package: 'aisdk:@ai-sdk/openai-compatible',
      settings: { apiKey: KEY, baseURL: origin },
      models: { y: { name: 'y' } },
      ...changes,
    },
  })
  const check = async (info) =>
    session.check(
      await read(
        '2.5.1',
        v2Sources({
          model: { providerID: 'nuphos-custom', model: 'y' },
          providers: provider(),
          ...info,
        }),
        session.env,
      ),
    )

  await check()
  for (const info of [
    { providers: provider({ settings: { apiKey: KEY, baseURL: 'https://elsewhere.invalid/v1' } }) },
    { providers: provider({ package: 'aisdk:@ai-sdk/anthropic' }) },
    { providers: provider({ package: '@ai-sdk/openai-compatible' }) },
    { providers: provider({ models: { y: { name: 'y' }, z: { name: 'z' } } }) },
    { providers: {} },
    { providers: undefined },
    { model: { providerID: 'other', model: 'y' } },
    { model: 'nuphos-custom' },
    { model: undefined },
  ])
    await assert.rejects(check(info), /overrides the compatible provider/u)
})
