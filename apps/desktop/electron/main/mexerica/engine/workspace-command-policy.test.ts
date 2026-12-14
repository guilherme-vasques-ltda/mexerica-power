import assert from 'node:assert/strict'
import { test } from 'node:test'

import { evaluateWorkspaceCommand } from './workspace-command-policy.ts'

import type { WorkspaceCommandInput } from './workspace-command-policy.ts'

const full: WorkspaceCommandInput = {
  scope: {
    owner: 'owner',
    actor: 'owner',
    team: 'team',
    chat: 'chat',
    turn: 'turn',
    device: 'device',
    deviceOwner: 'owner',
    folder: '01234567-89ab-cdef-0123-456789abcdef',
    offerHash: 'a'.repeat(64),
    requestId: 'request',
    mode: 'full-access',
    turnOrigin: 'owner',
  },
  command: 'git status',
  shell: 'bash',
  timeoutMs: 10_000,
  readExternal: false,
}

test('only an owner-started full-access turn can run directly before reading external text', () => {
  for (const [shell, command] of [
    ['bash', 'git status'],
    ['powershell', 'Write-Output texto'],
    ['bash', 'printf texto'],
    ['powershell', 'git status'],
    ['bash', 'npm test; git diff'],
  ] as const) {
    for (const mode of ['automatic', 'full-access'] as const) {
      for (const turnOrigin of ['owner', 'other'] as const) {
        for (const readExternal of [true, false]) {
          const result = evaluateWorkspaceCommand({
            ...full,
            shell,
            readExternal,
            command,
            scope: { ...full.scope, mode, turnOrigin },
          })

          assert.equal(
            result.decision,
            mode === 'full-access' && turnOrigin === 'owner' && !readExternal ? 'allow' : 'ask',
          )
        }
      }
    }
  }
})

test('refuses delegated actors and devices belonging to someone else in either mode', () => {
  for (const mode of ['automatic', 'full-access'] as const) {
    for (const turnOrigin of ['owner', 'other'] as const) {
      for (const scope of [
        { ...full.scope, mode, turnOrigin, actor: 'guest' },
        { ...full.scope, mode, turnOrigin, deviceOwner: 'other' },
      ]) {
        assert.deepEqual(evaluateWorkspaceCommand({ ...full, scope }), { decision: 'refuse' })
      }
    }
  }
})

test('flags visible Git mentions for the warning, not to waive approval', () => {
  for (const command of [
    'git status',
    'printf texto; git diff',
    '"./git" log',
    '& "C:\\Tools\\GIT.EXE" status',
    'cmd /c git.cmd diff',
  ]) {
    const shell = command.startsWith('&') ? 'powershell' : 'bash'
    const result = evaluateWorkspaceCommand({ ...full, command, shell, readExternal: true })

    assert.equal(result.decision, 'ask')
    assert.ok('git' in result && result.git, command)
  }
  for (const command of ['printf texto', 'legit diff', 'npm test', 'g""it status']) {
    const result = evaluateWorkspaceCommand({ ...full, command, readExternal: true })

    assert.equal(result.decision, 'ask')
    assert.ok('git' in result && !result.git, command)
  }
})

test('counts the whole command in UTF-16, including whitespace, without truncating', () => {
  const max = `${' '.repeat(998)}🍊`

  assert.equal(max.length, 1000)
  assert.equal(evaluateWorkspaceCommand({ ...full, command: max }).decision, 'allow')
  assert.equal(evaluateWorkspaceCommand({ ...full, command: 'a'.repeat(1000) }).decision, 'allow')
  for (const command of [`${max} `, 'a'.repeat(1001), '', '   ']) {
    assert.deepEqual(evaluateWorkspaceCommand({ ...full, command }), { decision: 'refuse' })
  }
})

test('refuses commands unsafe to show even when no card is needed', () => {
  for (const char of [
    '\0',
    '\t',
    '\n',
    '\r',
    '\u001b',
    '\u007f',
    '\u009b',
    '\u2028',
    '\u2029',
    '\u202e',
    '\u2067',
    '\u200b',
    '\ud800',
  ]) {
    for (const readExternal of [true, false]) {
      assert.deepEqual(
        evaluateWorkspaceCommand({ ...full, command: `echo ${char}text`, readExternal }),
        { decision: 'refuse' },
      )
    }
  }
})

test('refuses malformed arguments and authority records without reading accessors', () => {
  for (const input of [
    null,
    { ...full, command: 123 },
    { ...full, shell: 'cmd' },
    { ...full, readExternal: 'false' },
    { ...full, delegated: false },
    ...[0, -1, 1.5, Infinity, NaN, 2 ** 31, '1000'].map((timeoutMs) => ({ ...full, timeoutMs })),
    ...[
      null,
      { ...full.scope, folder: '/workspace/example' },
      { ...full.scope, offerHash: 'unchecked' },
      { ...full.scope, owner: '' },
      { ...full.scope, team: 'team\n' },
      { ...full.scope, device: '' },
      { ...full.scope, requestId: '' },
      { ...full.scope, mode: 'unknown' },
      { ...full.scope, turnOrigin: 'delegated' },
      { ...full.scope, delegate: 'agent' },
      {
        ...full.scope,
        get actor() {
          return assert.fail('must not read actor through a getter')
        },
      },
    ].map((scope) => ({ ...full, scope })),
  ]) {
    assert.deepEqual(evaluateWorkspaceCommand(input as WorkspaceCommandInput), {
      decision: 'refuse',
    })
  }
})

test('binds every argument and scope field to the exact SHA-256 without normalization', () => {
  const result = evaluateWorkspaceCommand(full)

  assert.ok('hash' in result)
  assert.match(result.hash, /^[0-9a-f]{64}$/u)
  assert.deepEqual(evaluateWorkspaceCommand({ ...full, scope: { ...full.scope } }), result)

  const { owner, actor, deviceOwner, ...rest } = full.scope
  const reordered = { ...rest, deviceOwner, actor, owner }

  assert.deepEqual(evaluateWorkspaceCommand({ ...full, scope: reordered }), result)
  const hashes = new Set([result.hash])

  for (const input of [
    { ...full, shell: 'powershell' },
    { ...full, timeoutMs: 10_001 },
    { ...full, readExternal: true },
    ...[' git status', 'git status ', 'git  status', 'echo é', 'echo e\u0301'].map((command) => ({
      ...full,
      command,
    })),
    ...[
      { owner: 'other', actor: 'other', deviceOwner: 'other' },
      { team: 'other' },
      { chat: 'other' },
      { turn: 'other' },
      { device: 'other' },
      { folder: '11234567-89ab-cdef-0123-456789abcdef' },
      { offerHash: 'b'.repeat(64) },
      { requestId: 'other' },
      { mode: 'automatic' as const },
      { turnOrigin: 'other' as const },
    ].map((scope) => ({ ...full, scope: { ...full.scope, ...scope } })),
  ] satisfies WorkspaceCommandInput[]) {
    const changed = evaluateWorkspaceCommand(input)

    assert.ok('hash' in changed)
    assert.ok(!hashes.has(changed.hash))
    hashes.add(changed.hash)
  }
})
