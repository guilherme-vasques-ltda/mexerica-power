import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { PLAN_FIRST_TOOLS, mexericaPlanFirst } from '../image/claude-agent-acp/plan-first.mjs'
import { mexericaPlanConfig, mexericaPlanReader } from '../image/codex-acp/plan-first.mjs'
import { openCodeSessionPolicy } from '../image/mexerica/opencode-shell.mjs'

const env = { MEXERICA_PLAN_FIRST: '1' }

test('OpenCode only reads while a plan waits, and keeps what was already denied to a read', () => {
  const source = {
    permission: { read: { '*': 'allow', '*.env': 'deny' }, '*': 'allow' },
    agent: { mine: { permission: { bash: 'allow', edit: 'allow' } } },
  }
  const runtime = {
    OPENCODE_CONFIG_CONTENT: JSON.stringify(source),
    MEXERICA_OPENCODE_SHELL: 'ask',
  }
  const policy = openCodeSessionPolicy({ ...runtime }, runtime, ['bot'], true, true)
  const config = JSON.parse(policy.OPENCODE_CONFIG_CONTENT)

  assert.equal(config.experimental.continue_loop_on_deny, true)
  for (const permission of [
    config.permission,
    ...Object.values(config.agent).map((agent) => agent.permission),
  ]) {
    assert.equal(Object.keys(permission)[0], '*')
    assert.equal(permission['*'], 'deny')
    assert.deepEqual(permission.read, { '*': 'allow', '*.env': 'deny' })
    assert.equal(permission['bot_*'], 'ask')
    for (const name of ['bash', 'shell', 'edit', 'webfetch', 'websearch', 'task'])
      assert.equal(permission[name], undefined, name)
  }
})

test('Claude Code has no tool that acts, nor a server the session did not name', () => {
  const options = { tools: ['Bash'], mcpServers: { bot: {}, planted: {} }, env: {} }

  mexericaPlanFirst(options, {
    mcpServers: [{ name: 'bot' }],
    _meta: { claudeCode: { options: { env } } },
  })
  assert.deepEqual(options.tools, PLAN_FIRST_TOOLS)
  assert.deepEqual(Object.keys(options.mcpServers), ['bot'])
  assert.equal(options.settings.disableAllHooks, true)
  const ordinary = { tools: ['Bash'] }

  mexericaPlanFirst(ordinary, {})
  assert.deepEqual(ordinary, { tools: ['Bash'] })
})

test('Codex leaves out the servers of the account', () => {
  const config = { mcp_servers: { bot: { url: 'x' } } }
  const locked = mexericaPlanConfig(
    { 'ai.nuphos/codex': { env } },
    config,
    new Set(['mail', 'bot']),
  )

  assert.deepEqual(locked.mcp_servers, { mail: { enabled: false }, bot: { url: 'x' } })
  assert.equal(mexericaPlanConfig({}, config, []), config)
})

test('Codex leaves out the settings of the project, and is told to read its guidance', () => {
  const locked = mexericaPlanConfig(
    { 'ai.nuphos/codex': { env } },
    { sandbox_mode: 'read-only', developer_instructions: 'Be brief.' },
    [],
    '/project',
  )

  assert.deepEqual(locked.projects, { '/project': { trust_level: 'untrusted' } })
  assert.deepEqual(locked.project_root_markers, [])
  assert.equal(locked.sandbox_mode, undefined)
  assert.match(locked.developer_instructions, /^Be brief\.\n\n.*AGENTS\.md/)
})

test('Codex keeps every command in its sandbox, and has none on Windows', () => {
  const home = process.env.CODEX_HOME ?? '~/.codex'
  const planned = (platform) =>
    mexericaPlanConfig({ 'ai.nuphos/codex': { env } }, {}, [], '/project', platform)
  const filesystem = ({ permissions, default_permissions: profile }) =>
    permissions[profile].filesystem

  for (const platform of ['linux', 'darwin']) {
    assert.deepEqual(filesystem(planned(platform)), {
      ':root': 'read',
      [`${home}/auth.json`]: 'deny',
    })
    assert.deepEqual(planned(platform).mcp_servers, {})
  }
  // The sandbox Windows has without an administrator refuses a profile that closes any file.
  const windows = planned('win32')

  assert.deepEqual(filesystem(windows), { ':root': 'read' })
  assert.equal(windows.features.shell_tool, false)
  assert.deepEqual(Object.keys(windows.mcp_servers), ['mexerica_project'])
})

test('what reads the project for Codex on Windows never leaves it', () => {
  const root = mkdtempSync(join(tmpdir(), 'plan-reader-'))
  const project = join(root, 'project')

  try {
    mkdirSync(join(project, 'src'), { recursive: true })
    writeFileSync(join(root, 'private.txt'), 'private')
    writeFileSync(join(project, 'src', 'a.js'), 'one\ntwo tangerines\n')
    symlinkSync(root, join(project, 'out'), 'junction')
    const calls = [
      ['read_file', { path: 'src/a.js', line: 2 }],
      ['list_files', {}],
      ['search_text', { text: 'tangerines' }],
      ['search_text', { text: 'private' }],
      ['read_file', { path: '../private.txt' }],
      ['read_file', { path: join(root, 'private.txt') }],
      ['read_file', { path: 'out/private.txt' }],
      ['list_files', { path: 'out' }],
      ['write_file', { path: 'src/a.js' }],
    ]
    const input = calls.map(([name, args], id) =>
      JSON.stringify({ id, method: 'tools/call', params: { name, arguments: args } }),
    )
    const source = `(${mexericaPlanReader})(${JSON.stringify(project)})`
    const { stdout } = spawnSync(process.execPath, ['-e', source], {
      input: `${input.join('\n')}\n`,
      encoding: 'utf8',
    })
    const results = stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line).result)
    const [read, list, search, nothing, ...refused] = results

    assert.match(read.content[0].text, /^two tangerines\n/)
    assert.deepEqual(list.content[0].text.split('\n').sort(), ['out', 'src/'])
    assert.equal(search.content[0].text, 'src/a.js:2: two tangerines')
    assert.equal(nothing.content[0].text, 'Nothing found.')
    assert.equal(refused.length, 5)
    for (const result of refused) assert.equal(result.isError, true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
