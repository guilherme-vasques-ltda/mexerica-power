// Mexerica: what the person denies in OpenCode's own configuration stays denied in a conversation.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { promisify } from 'node:util'

import { agentEnv, runShim } from '../image/acp-shim.mjs'

/** The session's configuration for what the runtime's and the computer owner's files say. */
function content(t, { home, owner, env, servers = ['team'], files = {} }) {
  const root = mkdtempSync(join(tmpdir(), 'mexerica-person-rules-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (dir, name, value) => {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value))
  }
  const config = join(root, '.config', 'opencode')
  if (home) write(config, 'opencode.json', home)
  for (const [name, value] of Object.entries(files)) write(config, name, value)
  if (owner) write(join(root, 'owner'), 'opencode.json', owner)
  const runtime = {
    HOME: root,
    ...(owner ? { MEXERICA_OPENCODE_OWNER_CONFIG: join(root, 'owner') } : {}),
    ...env,
  }
  return JSON.parse(agentEnv('opencode', undefined, runtime, servers).OPENCODE_CONFIG_CONTENT)
}

// OpenCode decides by the last rule that matches: an agent's come after the global ones.
const wild = (pattern, value) =>
  new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replaceAll('*', '.*')
      .replaceAll('?', '.')}$`,
    's',
  ).test(value)
function decides(config, tool, resource = 'x', agent = 'build') {
  let decision = 'allow'
  for (const rules of [config.permission, config.agent[agent]?.permission ?? {}])
    for (const [key, rule] of Object.entries(rules))
      if (wild(key, tool))
        for (const [pattern, effect] of Object.entries(
          typeof rule === 'string' ? { '*': rule } : rule,
        ))
          if (wild(pattern, resource)) decision = effect
  return decision
}

test('a tool the person denies is denied in every agent, wherever they wrote it', (t) => {
  const denied = { permission: { edit: 'deny', webfetch: 'deny', team_delete: 'deny' } }
  for (const where of [{ home: denied }, { owner: denied }])
    for (const agent of ['build', 'general', 'explore', 'plan']) {
      const config = content(t, where)
      for (const tool of ['edit', 'webfetch', 'team_delete'])
        assert.equal(decides(config, tool, 'x', agent), 'deny', `${agent} ${tool}`)
      assert.equal(decides(config, 'team_read', 'x', agent), 'ask')
    }
})

test('denying everything leaves only what the person names, and the tools of Mexerica', (t) => {
  const config = content(t, {
    owner: {
      permission: { '*': 'deny', read: 'allow', edit: { 'src/*': 'allow' }, team_a: 'ask' },
    },
  })

  assert.equal(decides(config, 'webfetch'), 'deny')
  assert.equal(decides(config, 'websearch'), 'deny')
  assert.equal(decides(config, 'team_b'), 'deny')
  assert.equal(decides(config, 'team_a'), 'ask')
  assert.equal(decides(config, 'edit', 'README.md'), 'deny')
  assert.equal(decides(config, 'edit', 'src/a.ts'), 'ask')
  assert.equal(decides(config, 'read', 'a.txt'), 'allow')
  assert.equal(decides(config, 'read', '.env'), 'ask')
  assert.equal(decides(config, 'nuphos-tools_channel_post'), 'allow')
  assert.equal(decides(config, 'nuphos-tools_other'), 'ask')
})

test('a later rule of the person takes the place of an earlier one, as OpenCode reads it', (t) => {
  const config = content(t, {
    home: {
      permission: {
        team_a: 'deny',
        '*': 'ask',
        team_b: 'deny',
        edit: { '*': 'deny', 'docs/*': 'allow' },
      },
    },
  })

  assert.equal(decides(config, 'team_a'), 'ask')
  assert.equal(decides(config, 'team_b'), 'deny')
  assert.equal(decides(config, 'edit', 'a.ts'), 'deny')
  assert.equal(decides(config, 'edit', 'docs/a.md'), 'ask')
})

test('nothing the person allows opens more than before', (t) => {
  const before = content(t, {})
  const allowed = { permission: 'allow', agent: { build: { permission: { '*': 'allow' } } } }
  for (const where of [{ home: allowed }, { owner: allowed }]) {
    const config = content(t, where)
    assert.deepEqual(config, before)
  }
  const mixed = content(t, {
    owner: {
      permission: {
        external_directory: { '*': 'allow', '/etc/*': 'deny' },
        bash: 'allow',
        read: 'ask',
      },
    },
  })
  assert.equal(decides(mixed, 'external_directory', '/tmp/a'), 'ask')
  assert.equal(decides(mixed, 'external_directory', '/etc/a'), 'deny')
  assert.equal(decides(mixed, 'bash'), 'deny')
  assert.equal(decides(mixed, 'read'), 'ask')
})

test('rules of one agent, the older tools map and the OpenCode 2.x list are read too', (t) => {
  const own = content(t, { owner: { agent: { build: { permission: { edit: 'deny' } } } } })
  assert.equal(decides(own, 'edit'), 'deny')
  assert.equal(decides(own, 'edit', 'x', 'general'), 'ask')

  const closed = content(t, { owner: { agent: { build: { permission: { '*': 'deny' } } } } })
  assert.equal(decides(closed, 'read'), 'deny')
  assert.equal(decides(closed, 'nuphos-tools_channel_post'), 'allow')

  const older = content(t, { owner: { tools: { write: false, webfetch: false, team_a: false } } })
  for (const tool of ['edit', 'webfetch', 'team_a']) assert.equal(decides(older, tool), 'deny')

  const list = [
    { action: 'edit', resource: '*', effect: 'deny' },
    { action: 'team_*', resource: '*', effect: 'deny' },
  ]
  const v2 = content(t, {
    files: { 'opencode.jsonc': `// mine\n${JSON.stringify({ permissions: list })}` },
  })
  assert.equal(decides(v2, 'edit'), 'deny')
  assert.equal(decides(v2, 'team_a'), 'deny')
})

test('with the shell on, a command the person denies stays denied', (t) => {
  const config = content(t, {
    env: { MEXERICA_OPENCODE_SHELL: 'ask' },
    owner: { permission: { bash: { 'git push*': 'deny', '*x': 'allow' } } },
  })

  for (const tool of ['bash', 'shell']) {
    assert.equal(decides(config, tool, 'git push origin'), 'deny')
    assert.equal(decides(config, tool, 'ls'), 'ask')
  }
})

test("the owner's file is read after the Agent's own, which cannot open what it denies", (t) => {
  const config = content(t, {
    home: { permission: { edit: 'allow', team_a: 'allow' } },
    owner: { permission: { edit: 'deny', 'team_*': 'deny' } },
  })

  assert.equal(decides(config, 'edit'), 'deny')
  assert.equal(decides(config, 'team_a'), 'deny')
})

test('a file that sets permissions and cannot be read keeps OpenCode from starting', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'mexerica-person-rules-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, '.config', 'opencode')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'opencode.json'), '{ "permission": { "edit": "deny" ')
  const input = new PassThrough()
  const output = new PassThrough()
  let spawned = false
  runShim({
    provider: 'opencode',
    input,
    output,
    runtimeEnv: { HOME: root, PATH: '' },
    spawnAgent: () => (spawned = true),
    onExit: () => {},
    log: () => {},
  })
  const answer = new Promise((resolve) => output.once('data', (line) => resolve(JSON.parse(line))))
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\n`)

  assert.match((await answer).error.message, /opencode\.json sets permissions but is not valid/)
  assert.equal(spawned, false)
  writeFileSync(join(dir, 'opencode.json'), '{ "model": "a/b" ')
  assert.doesNotThrow(() => agentEnv('opencode', undefined, { HOME: root }))
})

const partlyRead = { permission: { read: { '*': 'allow', 'secret/*': 'deny' } } }

test('reading a file of secrets still asks beside a rule for other files', (t) => {
  const config = content(t, { owner: partlyRead })

  for (const file of ['.env', 'a/.env', '.env.local'])
    assert.equal(decides(config, 'read', file), 'ask')
  assert.equal(decides(config, 'read', 'a.txt'), 'allow')
  assert.equal(decides(config, 'read', 'secret/.env'), 'deny')
})

test('a session that asks about everything goes on asking', (t) => {
  const env = { OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: { '*': 'ask' } }) }
  const config = content(t, { owner: partlyRead, env })

  assert.equal(decides(config, 'read', 'a.txt'), 'ask')
  assert.equal(decides(config, 'read', 'secret/a'), 'deny')
})

test("what OpenCode denies its own agents stays denied under the person's rules", (t) => {
  const open = content(t, { owner: { permission: { '*': 'deny', read: 'allow', task: 'allow' } } })
  for (const agent of ['explore', 'plan'])
    assert.equal(decides(open, 'task', 'general', agent), 'deny', agent)
  assert.equal(decides(open, 'read', 'a.txt', 'explore'), 'allow')
  assert.equal(decides(open, 'grep', 'x', 'explore'), 'deny')

  const ask = content(t, { owner: { permission: { '*': 'ask', skill: 'allow' } } })
  assert.equal(decides(ask, 'skill', 'x', 'explore'), 'deny')
  assert.equal(decides(ask, 'grep', 'x', 'explore'), 'ask')
  assert.equal(decides(ask, 'todowrite', 'x', 'general'), 'deny')
  assert.equal(decides(ask, 'question', 'x', 'general'), 'deny')
  assert.equal(decides(ask, 'plan_exit', 'x', 'build'), 'deny')
  assert.equal(decides(ask, 'nuphos-tools_channel_post', 'x', 'explore'), 'allow')
})

test('an OpenCode 2.x list keeps its first denial, and an exception after it', (t) => {
  const rule = (action, resource, effect) => ({ action, resource, effect })
  const all = content(t, {
    owner: { permissions: [rule('*', '*', 'deny'), rule('*', 'src/*', 'allow')] },
  })
  assert.equal(decides(all, 'read', 'secret/a'), 'deny')
  assert.equal(decides(all, 'team_a'), 'deny')

  const read = content(t, {
    owner: { permissions: [rule('read', '*', 'deny'), rule('read', 'src/*', 'allow')] },
  })
  assert.equal(decides(read, 'read', 'a'), 'deny')
  assert.equal(decides(read, 'read', 'src/a'), 'allow')
})

test('a tool that takes one word is never given patterns', (t) => {
  const config = content(t, { owner: { permission: { '*': { '*': 'allow', '*.pem': 'deny' } } } })

  for (const { permission } of [config, ...Object.values(config.agent)])
    for (const tool of ['webfetch', 'websearch', 'question', 'todowrite', 'doom_loop'])
      assert.ok(['string', 'undefined'].includes(typeof permission[tool]), tool)
})

test('a pattern without a star may be written twice', { timeout: 60_000 }, async (t) => {
  const rule = (resource, effect) => ({ action: '?ead', resource, effect })
  const twice = {
    agent: { permission: { '?ead': 'deny' }, agent: { build: { permission: { '?ead': 'ask' } } } },
    list: { permissions: [rule('*', 'deny'), rule('src/*', 'allow')] },
  }
  const image = new URL('../image/acp-shim.mjs', import.meta.url).href
  const configs = {}
  for (const [name, owner] of Object.entries(twice)) {
    const root = mkdtempSync(join(tmpdir(), 'mexerica-person-rules-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    writeFileSync(join(root, 'opencode.json'), JSON.stringify(owner))
    // In a process of its own: a loop that never ends could not be stopped from this one.
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { agentEnv } from ${JSON.stringify(image)}
        const env = { HOME: ${JSON.stringify(root)}, MEXERICA_OPENCODE_OWNER_CONFIG: ${JSON.stringify(root)} }
        process.stdout.write(agentEnv('opencode', undefined, env, []).OPENCODE_CONFIG_CONTENT, () => process.exit(0))`,
      ],
      { timeout: 20_000 },
    )
    configs[name] = JSON.parse(stdout)
  }
  assert.equal(decides(configs.agent, 'read', 'a', 'plan'), 'deny')
  assert.equal(decides(configs.agent, 'read', 'a', 'build'), 'ask')
  assert.equal(decides(configs.list, 'read', 'a'), 'deny')
  assert.notEqual(decides(configs.list, 'read', 'src/a'), 'deny')
})
