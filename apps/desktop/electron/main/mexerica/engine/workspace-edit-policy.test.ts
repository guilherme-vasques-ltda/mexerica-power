import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  evaluateWorkspaceEdit,
  isWorkspaceEditPathAllowed,
  snapshotWorkspaceEditFile,
} from './workspace-edit-policy.ts'

import type { WorkspaceEditInput } from './workspace-edit-policy.ts'

const before = snapshotWorkspaceEditFile(Buffer.from('old\n'), 0o644)
const after = snapshotWorkspaceEditFile(Buffer.from('new\n'), 0o644)
const input = {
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
    mode: 'automatic',
    turnOrigin: 'owner',
  },
  operation: 'edit',
  changes: [{ path: 'src/arquivo.ts', before, after }],
  diff: '-old\n+new\n',
  priorRemovedFiles: 0,
  contentSafety: 'safe-to-display',
} satisfies WorkspaceEditInput

const full: WorkspaceEditInput = {
  ...input,
  scope: { ...input.scope, mode: 'full-access' },
}

function withPath(path: string, request: WorkspaceEditInput = input): WorkspaceEditInput {
  return { ...request, changes: [{ path, before, after }] }
}

test('allows normal local edits and highlights special targets in full access', () => {
  for (const request of [input, full]) {
    const result = evaluateWorkspaceEdit(request)

    assert.equal(result.decision, 'allow')
    assert.ok('alerts' in result && result.alerts.length === 0)
  }
  for (const path of [
    'package.json',
    'tools/GNUMakefile',
    'scripts/start.SH',
    'scripts/start.ps1',
    'packages/x/.GitHub/Workflows/launch.yml',
    '.npmrc',
    '.envrc',
    '.pre-commit-config.yaml',
    'setup.py',
    'proj/PyProject.toml',
    'docker/Dockerfile.dev',
    '.vscode/tasks.json',
    'packages/proj/.VSCode/Settings.json',
    'packages/proj/AGENTS.md',
    'CLAUDE.md',
    '.claude/commands/verify.md',
    '.pi/settings.json',
    '.mcp.json',
    '.cursorrules',
    '.github/copilot-instructions.md',
    'src/ｐａｃｋａｇｅ．ｊｓｏｎ',
  ]) {
    assert.equal(evaluateWorkspaceEdit(withPath(path)).decision, 'ask', path)
    const result = evaluateWorkspaceEdit(withPath(path, full))

    assert.equal(result.decision, 'allow', path)
    assert.ok('alerts' in result && result.alerts.includes('special-target'), path)
  }
  assert.equal(evaluateWorkspaceEdit(withPath('src/package.json.md')).decision, 'allow')
})

test('uses owner, device ownership and origin independently of requested mode', () => {
  for (const request of [input, full]) {
    assert.equal(
      evaluateWorkspaceEdit({ ...request, scope: { ...request.scope, actor: 'guest' } }).decision,
      'ask',
    )
    assert.equal(
      evaluateWorkspaceEdit({ ...request, scope: { ...request.scope, turnOrigin: 'other' } })
        .decision,
      'ask',
    )
    assert.deepEqual(
      evaluateWorkspaceEdit({ ...request, scope: { ...request.scope, deviceOwner: 'other' } }),
      { decision: 'refuse', reason: 'device-not-owned' },
    )
  }
})

test('refuses unsafe paths and private or unclassified content without echoing it', () => {
  for (const path of [
    '.',
    '..',
    '/src/index.ts',
    './index.ts',
    'src/../index.ts',
    'dir//file',
    'dir/file/',
    'dir\\file',
    'C:file',
    '~/.config',
    'dir/file:stream',
    'dir/COM¹.txt',
    'dir/.ｇｉｔ/module',
    'dir/.GIT.',
    'dir/.git /module',
    'dir/git~1/module',
    'dir/.git\u200b/config',
    'dir/.git',
    'dir/.git/HEAD',
    'dir/.g\u0130t/HEAD',
    'dir/.ssh/config',
    'dir/.aws/config',
    'dir/.config/gcloud/profiles',
    'dir/.mexerica-dev/cache',
    'dir/.nuphos/preferences',
    'dir/.env.local',
    'dir/credentials.json',
    'dir/key.p12',
    'dir/Google Chrome/Profile',
    'dir/.claude/.credentials.json',
    'dir/.pi/auth.json',
    'dir/\ud800',
    'dir/a\nb',
  ]) {
    assert.equal(isWorkspaceEditPathAllowed(path), false, path)
    assert.deepEqual(evaluateWorkspaceEdit(withPath(path, full)), {
      decision: 'refuse',
      reason: 'unsafe-path',
    })
  }
  assert.equal(isWorkspaceEditPathAllowed('src/ação.ts'), true)
  for (const contentSafety of ['private', 'unknown'] as const) {
    assert.deepEqual(evaluateWorkspaceEdit({ ...full, contentSafety }), {
      decision: 'refuse',
      reason: 'unsafe-content',
    })
  }
})

test('asks for mode changes and executable files without minting privileged bits', () => {
  for (const [previous, next] of [
    [before, { ...after, mode: 0o755 }],
    [
      { ...before, mode: 0o755 },
      { ...after, mode: 0o755 },
    ],
    [before, { ...after, mode: 0o600 }],
    [before, { ...before, mode: 0o755 }],
  ]) {
    const changes = [{ path: 'app.bin', before: previous, after: next }]

    assert.equal(evaluateWorkspaceEdit({ ...input, changes }).decision, 'ask')
    const result = evaluateWorkspaceEdit({ ...full, changes })

    assert.equal(result.decision, 'allow')
    assert.ok('alerts' in result && result.alerts.includes('mode-or-executable'))
  }
  assert.equal(
    evaluateWorkspaceEdit({
      ...full,
      changes: [{ path: 'app.bin', before, after: { ...after, mode: 0o4755 } }],
    }).decision,
    'refuse',
  )
})

test('counts distinct removals across a turn and treats every directory removal as mass removal', () => {
  const removal = { ...input, operation: 'remove' } satisfies WorkspaceEditInput
  const files = Array.from({ length: 21 }, (_, i) => ({
    path: `src/${i}.txt`,
    before,
    after: null,
  }))

  assert.equal(evaluateWorkspaceEdit({ ...removal, changes: files.slice(0, 20) }).decision, 'allow')
  assert.equal(evaluateWorkspaceEdit({ ...removal, changes: files }).decision, 'ask')
  assert.equal(
    evaluateWorkspaceEdit({ ...removal, changes: files.slice(0, 1), priorRemovedFiles: 20 })
      .decision,
    'ask',
  )
  const changes = [
    { path: 'src', before: { kind: 'directory', mode: 0o755 }, after: null },
  ] as const

  assert.equal(evaluateWorkspaceEdit({ ...removal, changes }).decision, 'ask')
  const result = evaluateWorkspaceEdit({ ...full, operation: 'remove', changes })

  assert.equal(result.decision, 'allow')
  assert.ok('alerts' in result && result.alerts.includes('mass-removal'))
})

test('binds the exact displayed diff, ordered effect, scope and before/after bytes and modes', () => {
  const plan = evaluateWorkspaceEdit(input)

  assert.ok('hash' in plan)
  assert.match(plan.hash, /^[a-f0-9]{64}$/u)
  assert.deepEqual(evaluateWorkspaceEdit(structuredClone(input)), plan)
  const second = { path: 'src/second.ts', before, after }
  const ordered = evaluateWorkspaceEdit({ ...input, changes: [...input.changes, second] })
  const reversed = evaluateWorkspaceEdit({ ...input, changes: [second, ...input.changes] })

  assert.ok('hash' in ordered && 'hash' in reversed)
  assert.notEqual(ordered.hash, reversed.hash)
  for (const request of [
    ...Object.entries({
      ...input.scope,
      mode: 'full-access',
      turnOrigin: 'other',
      folder: '01234567-89ab-cdef-0123-456789abcdee',
      offerHash: 'b'.repeat(64),
    })
      .filter(([key]) => key !== 'owner' && key !== 'deviceOwner')
      .map(([key, value]) => ({
        ...input,
        scope: {
          ...input.scope,
          [key]: ['mode', 'turnOrigin', 'folder', 'offerHash'].includes(key) ? value : `${value}2`,
        },
      })),
    { ...input, scope: { ...input.scope, owner: 'second', deviceOwner: 'second' } },
    { ...input, operation: 'write' },
    withPath('src/other.ts'),
    { ...input, diff: `${input.diff}\n` },
    { ...input, priorRemovedFiles: 1 },
    { ...input, changes: [{ ...input.changes[0], before: { ...before, mode: 0o600 } }] },
    { ...input, changes: [{ ...input.changes[0], after: { ...after, mode: 0o600 } }] },
    {
      ...input,
      changes: [
        { ...input.changes[0], before: snapshotWorkspaceEditFile(Buffer.from([0]), 0o644) },
      ],
    },
    {
      ...input,
      changes: [{ ...input.changes[0], after: snapshotWorkspaceEditFile(Buffer.from([0]), 0o644) }],
    },
  ] satisfies WorkspaceEditInput[]) {
    const result = evaluateWorkspaceEdit(request)

    assert.ok('hash' in result)
    assert.notEqual(result.hash, plan.hash)
  }
  assert.equal('diff' in plan || 'changes' in plan, false)
})

test('refuses malformed plans, aliases, incomplete effects and unbound previews', () => {
  const change = input.changes[0]
  const getter = {
    ...input,
    get diff(): string {
      throw new Error('untrusted accessor called')
    },
  }

  for (const request of [
    null,
    [],
    {},
    getter,
    { ...input, scope: { ...input.scope, mode: 'full-access ' } },
    { ...input, scope: { ...input.scope, turnOrigin: true } },
    { ...input, scope: { ...input.scope, device: '' } },
    { ...input, scope: { ...input.scope, offerHash: '0' } },
    { ...input, approved: true },
    { ...input, operation: 'rename' },
    { ...input, changes: [] },
    { ...input, changes: Array.from({ length: 1025 }, () => change) },
    { ...input, changes: new Array(1) },
    { ...input, changes: [change, { ...change, path: change.path.toUpperCase() }] },
    { ...input, changes: [change, { ...change, path: `${change.path}/file` }] },
    { ...input, changes: [{ ...change, before: null }] },
    { ...input, changes: [{ ...change, after: before }] },
    { ...input, changes: [{ ...change, after: { ...after, sha256: 'fake' } }] },
    { ...input, changes: [{ ...change, after: { ...after, mode: Number.NaN } }] },
    { ...input, changes: [{ ...change, after: { ...after, mode: '644' } }] },
    { ...input, changes: [{ ...change, after: { ...after, mode: 0o100644 } }] },
    { ...input, operation: 'remove' },
    { ...input, diff: '' },
    { ...input, diff: '\ud800' },
    { ...input, diff: '\u001b[0m' },
    { ...input, priorRemovedFiles: -1 },
    { ...input, priorRemovedFiles: 0.5 },
    { ...input, priorRemovedFiles: Number.POSITIVE_INFINITY },
  ]) {
    assert.equal(evaluateWorkspaceEdit(request as WorkspaceEditInput).decision, 'refuse')
  }
  assert.equal(
    evaluateWorkspaceEdit({ ...input, operation: 'write', changes: [{ ...change, before: null }] })
      .decision,
    'allow',
  )
})

test('bounds the bound preview by bytes without truncating or normalizing it', () => {
  const bytes = 256 * 1024
  const diff = 'é'.repeat(bytes / 2)
  const exact = evaluateWorkspaceEdit({ ...input, diff })
  const sameLength = evaluateWorkspaceEdit({ ...input, diff: diff.replace('é', 'è') })

  assert.ok('hash' in exact && 'hash' in sameLength)
  assert.notEqual(exact.hash, sameLength.hash)
  assert.deepEqual(evaluateWorkspaceEdit({ ...input, diff: `${diff}a` }), {
    decision: 'refuse',
    reason: 'unsafe-content',
  })
})
