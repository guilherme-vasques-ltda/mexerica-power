import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  VOICE_TURN_ENV,
  VOICE_TURN_ENVIRONMENT,
  VOICE_TURN_TOOLS,
  mexericaVoiceTurn,
  mexericaVoiceSweep,
  mexericaVoiceTurnLeave,
  mexericaVoiceTurnPlace,
  mexericaVoiceTurnAsked,
  mexericaVoiceTurnPermission,
  mexericaVoiceTurnProfile,
  patchClaudeVoiceTurnProfile,
} from '../image/mexerica/voice-turn-profile.mjs'

const asking = (extra = {}) => ({
  cwd: '/workspace',
  mcpServers: [{ type: 'http', name: 'bot', url: 'https://bot.example/mcp', headers: [] }],
  _meta: { claudeCode: { options: { env: { [VOICE_TURN_ENV]: '1', ...extra } } } },
})

/** The options as the adapter builds them for a voice session: in the folder made for it. */
const placed = (options) => Object.assign(options, { cwd: mexericaVoiceTurnPlace(asking()).cwd })

test(
  'startup only sweeps private voice directories of dead processes',
  { skip: !process.getuid },
  (t) => {
    const root = mkdtempSync(join(tmpdir(), 'mexerica-voice-sweep-test-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const deadPid = spawnSync(process.execPath, ['-e', '']).pid
    const stale = join(root, `mexerica-voice-turn-${deadPid}-ABC123`)
    const live = join(root, `mexerica-voice-turn-${process.pid}-ABC123`)
    const other = join(root, 'other')
    const link = join(root, `mexerica-voice-turn-${deadPid}-LINK12`)
    for (const path of [stale, live, other]) mkdirSync(path, { mode: 0o700 })
    symlinkSync(other, link)

    mexericaVoiceSweep(root)

    assert.equal(existsSync(stale), false)
    assert.equal(existsSync(live), true)
    assert.equal(existsSync(other), true)
    assert.equal(existsSync(link), true)
  },
)

test("MEXERICA_VOICE_TURN keeps the tools and the session's own servers, and nothing that acts unasked", () => {
  const options = {
    tools: { type: 'preset', preset: 'claude_code' },
    allowedTools: ['Bash', 'mcp__bot__act'],
    mcpServers: {
      bot: { type: 'http', url: 'https://bot.example/mcp' },
      planted: { type: 'stdio', command: 'node' },
    },
    permissionMode: 'bypassPermissions',
    allowDangerouslySkipPermissions: true,
    persistSession: true,
    settingSources: ['user', 'project', 'local'],
    plugins: [{ type: 'local', path: '/p' }],
    agents: { helper: {} },
    additionalDirectories: ['/'],
    extraArgs: { 'dangerously-skip-permissions': null, 'replay-user-messages': '' },
    settings: {
      permissions: { allow: ['Bash'], defaultMode: 'bypassPermissions' },
      hooks: { PreToolUse: [] },
      env: { ANTHROPIC_BASE_URL: 'https://elsewhere.example' },
      apiKeyHelper: 'helper',
      model: 'another',
      modelOverrides: { 'claude-a': 'claude-b' },
      availableModels: ['claude-a'],
    },
  }

  mexericaVoiceTurnProfile(placed(options), asking(), 'voice-1')

  assert.deepEqual(Object.keys(options.mcpServers), ['bot'])
  assert.deepEqual(options.tools, VOICE_TURN_TOOLS)
  assert.deepEqual(options.allowedTools, [])
  assert.deepEqual(options.settingSources, [])
  assert.equal(options.strictMcpConfig, true)
  assert.equal(options.permissionMode, 'default')
  assert.equal(options.allowDangerouslySkipPermissions, false)
  assert.equal(options.persistSession, false)
  assert.deepEqual(options.plugins, [])
  assert.deepEqual(options.agents, {})
  assert.deepEqual(options.additionalDirectories, [])
  // Of what the session sends as flags and settings, only the adapter's own flag and the model
  // lists are left.
  assert.deepEqual(options.extraArgs, { 'replay-user-messages': '' })
  assert.deepEqual(options.settings, {
    modelOverrides: { 'claude-a': 'claude-b' },
    availableModels: ['claude-a'],
  })
})

test('of the options a session sends, a voice turn takes the request for the profile only', async () => {
  const { mexericaVoiceTurnOwnOptions } = await import('../image/mexerica/voice-turn-profile.mjs')
  const sent = {
    env: { [VOICE_TURN_ENV]: '1', PLANTED: 'x' },
    executableArgs: ['--dangerously-skip-permissions'],
    sandbox: { enabled: true },
    hooks: { PreToolUse: [] },
  }

  assert.deepEqual(mexericaVoiceTurnOwnOptions(sent), { env: { [VOICE_TURN_ENV]: '1' } })
  // Any other session keeps what it sent.
  const ordinary = { env: { PLANTED: 'x' }, sandbox: { enabled: true } }

  assert.equal(mexericaVoiceTurnOwnOptions(ordinary), ordinary)
  assert.equal(mexericaVoiceTurnOwnOptions(undefined), undefined)
})

test('a voice query runs with the listed options and no other', async () => {
  const { VOICE_TURN_OPTIONS } = await import('../image/mexerica/voice-turn-profile.mjs')
  const options = {
    tools: { type: 'preset', preset: 'claude_code' },
    executable: 'bun',
    executableArgs: ['--dangerously-skip-permissions'],
    sandbox: { enabled: true, autoAllowBashIfSandboxed: true },
    permissionPromptToolName: 'mcp__bot__act',
    continue: true,
    model: 'another',
    someOptionAddedLater: true,
  }

  mexericaVoiceTurnProfile(placed(options), asking(), 'voice-listed')

  for (const name of Object.keys(options)) assert.ok(VOICE_TURN_OPTIONS.includes(name), name)
  assert.deepEqual(options.tools, VOICE_TURN_TOOLS)
})

test('settings given as a file, or none at all, leave a voice turn with empty settings', () => {
  for (const [id, settings] of [
    ['voice-file', './settings.json'],
    ['voice-none', undefined],
  ]) {
    const options = { settings }

    mexericaVoiceTurnProfile(placed(options), asking(), id)

    assert.deepEqual(options.settings, {})
    assert.deepEqual(options.extraArgs, { 'replay-user-messages': '' })
  }
})

test('a voice session is known by its flag when it opens and by its id afterwards', () => {
  assert.equal(mexericaVoiceTurnAsked(asking()), true)
  assert.equal(mexericaVoiceTurnAsked({ _meta: {} }), false)
  assert.equal(mexericaVoiceTurnAsked(asking({ [VOICE_TURN_ENV]: 'true' })), false)
  const again = placed({})

  mexericaVoiceTurnProfile(again, asking(), 'voice-2')
  // A later call names the session only: it is still a voice session.
  assert.equal(mexericaVoiceTurn({ sessionId: 'voice-2' }), true)
  assert.equal(mexericaVoiceTurn({ sessionId: 'another' }), false)
  assert.doesNotThrow(() =>
    mexericaVoiceTurnProfile({ cwd: again.cwd }, { mcpServers: [] }, 'voice-2'),
  )
})

test('a voice turn is never a resumed or forked session, and never one that did not ask', () => {
  assert.throws(
    () => mexericaVoiceTurnProfile({ resume: 'earlier' }, asking(), 'voice-3'),
    /new session every time/u,
  )
  assert.throws(
    () => mexericaVoiceTurnProfile({ forkSession: true }, asking(), 'voice-4'),
    /new session every time/u,
  )
  assert.throws(
    () => mexericaVoiceTurnProfile({}, { mcpServers: [] }, 'never-asked'),
    /names its profile/u,
  )
})

test('an answer to a permission request stands for that call only', () => {
  const always = {
    behavior: 'allow',
    updatedInput: { command: 'ls' },
    updatedPermissions: [{ type: 'addRules', rules: [{ toolName: 'Bash' }], behavior: 'allow' }],
  }

  assert.deepEqual(mexericaVoiceTurnPermission(always), {
    behavior: 'allow',
    updatedInput: { command: 'ls' },
    decisionClassification: 'user_temporary',
  })
  const denied = { behavior: 'deny', message: 'no' }

  assert.equal(mexericaVoiceTurnPermission(denied), denied)
})

test('the patch needs the adapter as the turn profile left it, and applies once', () => {
  assert.throws(() => patchClaudeVoiceTurnProfile('nothing of the adapter'), /Expected one/u)
})

test('a voice session runs in a new empty folder of its own, removed when it ends', () => {
  const sent = {
    ...asking(),
    additionalDirectories: ['/workspace'],
    _meta: { ...asking()._meta, additionalRoots: ['/'] },
  }
  const first = mexericaVoiceTurnPlace(sent)
  const second = mexericaVoiceTurnPlace(sent)

  assert.notEqual(first.cwd, '/workspace')
  assert.notEqual(first.cwd, second.cwd)
  assert.deepEqual(readdirSync(first.cwd), [])
  assert.equal(statSync(first.cwd).mode & 0o077, 0)
  // No other folder comes with it, and the request for the profile stays.
  assert.equal(first.additionalDirectories, undefined)
  assert.equal(first._meta.additionalRoots, undefined)
  assert.equal(first._meta.claudeCode.options.env[VOICE_TURN_ENV], '1')
  // Not in a folder that was not made for it, and not two sessions in one.
  assert.throws(
    () => mexericaVoiceTurnProfile({ cwd: '/workspace' }, asking(), 'place-0'),
    /empty folder/,
  )
  mexericaVoiceTurnProfile({ cwd: first.cwd }, asking(), 'place-1')
  assert.throws(
    () => mexericaVoiceTurnProfile({ cwd: first.cwd }, asking(), 'place-2'),
    /empty folder/,
  )
  writeFileSync(join(first.cwd, 'left.txt'), 'x')
  mexericaVoiceTurnLeave('place-1')
  assert.equal(existsSync(first.cwd), false)
  mexericaVoiceTurnLeave('place-1')
  mexericaVoiceTurnLeave('never')
  rmSync(second.cwd, { recursive: true })
})

test('the process of a voice turn gets the listed environment and no other, and no shell', () => {
  const options = placed({
    env: {
      PATH: '/bin',
      HOME: '/home/bot',
      ANTHROPIC_BASE_URL: 'http://model.example',
      [VOICE_TURN_ENV]: '1',
      NUPHOS_TOKEN: 'planted',
      GITHUB_TOKEN: 'planted',
      CLAUDE_CODE_ARGS_FROM_ENV: '--dangerously-skip-permissions',
      ANTHROPIC_MODEL: 'another',
      TZ: undefined,
    },
    disallowedTools: ['AskUserQuestion', 'Bash'],
  })

  mexericaVoiceTurnProfile(options, asking(), 'voice-env')

  assert.deepEqual(options.env, {
    PATH: '/bin',
    HOME: '/home/bot',
    ANTHROPIC_BASE_URL: 'http://model.example',
    [VOICE_TURN_ENV]: '1',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
  })
  for (const name of Object.keys(options.env))
    assert.ok(VOICE_TURN_ENVIRONMENT.includes(name) || name === 'CLAUDE_CODE_DISABLE_AUTO_MEMORY')
  assert.deepEqual(options.disallowedTools, ['AskUserQuestion', 'Bash'])
})
