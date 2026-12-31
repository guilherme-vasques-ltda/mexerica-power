// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  TYPED_LINE_CAP,
  TypedLineTracker,
  detectSelfLaunch,
  normalizeBackspaces,
} from './typed-guard.ts'
import { MAX_TRACKED_SCOPES } from './typed-guard-rules.ts'

test('detectSelfLaunch denies agent launches with permission/sandbox bypass flags', () => {
  const denied = [
    'claude --dangerously-skip-permissions',
    'env FOO=1 codex --dangerously-bypass-approvals-and-sandbox',
    'npx @openai/codex --yolo',
    'pnpm dlx @anthropic-ai/claude-code --permission-mode bypassPermissions',
    'pnpm exec claude --dangerously-skip-permissions',
    'yarn exec codex --yolo',
    'npm x @google/gemini-cli -- -y',
    'gemini -y "fix everything"',
    'gemini -yp "fix everything"',
    'timeout 600 claude --dangerously-skip-permissions',
    'nice -n 10 codex --yolo',
    'sudo -u root claude --allow-all-tools',
    'bash -c "claude --dangerously-skip-permissions"',
    'sudo bash -c "claude --dangerously-skip-permissions"',
    'env X=1 sh -c "codex --yolo"',
    'cmd /c claude --dangerously-skip-permissions',
    'pwsh -c claude --dangerously-skip-permissions',
    '(claude --dangerously-skip-permissions)',
    '{ codex --yolo; }',
    'if true; then claude --dangerously-skip-permissions; fi',
    'codex -c approval_policy=never',
    'codex --config sandbox_mode=danger-full-access',
    'codex --config=approval_policy=never',
    'echo $(codex --ask-for-approval never)',
    'echo "claude --dangerously-skip-permissions" | sh',
    'printf "codex --yolo" | bash',
    'eval "claude --yolo"',
    'cla\\\nude --yolo',
    'claude --dangerously-skip-permissionx\bs\n',
    'bash -c "sh -c \'zsh -c \\"bash -c \\\\\\"echo hi\\\\\\"\\"\'"',
  ]

  for (const command of denied)
    assert.equal(detectSelfLaunch(command), 'deny', `expected deny for: ${command}`)
})

test('detectSelfLaunch returns confirm for plain agent launches and null for ordinary text', () => {
  assert.equal(detectSelfLaunch('claude "explain this file"'), 'confirm')
  assert.equal(detectSelfLaunch('npx @google/gemini-cli'), 'confirm')
  assert.equal(detectSelfLaunch('hello world'), null)
  assert.equal(detectSelfLaunch('npm run test'), null)
})

test('each agent name is judged by the flags after it, however long the line is', () => {
  const long = 'claude gemini texto '.repeat(400)

  assert.equal(detectSelfLaunch(long), 'confirm')
  assert.equal(detectSelfLaunch(long + '--yolo'), 'deny')
  assert.equal(detectSelfLaunch(long + '--approval-mode yolo'), 'deny')
  assert.equal(detectSelfLaunch(long + '-y'), 'deny')
  assert.equal(detectSelfLaunch('cursor-agent ' + long + '--force'), 'deny')
  assert.equal(detectSelfLaunch('claude texto -y --force'), 'confirm')
  assert.equal(detectSelfLaunch('--yolo -y claude gemini'), 'confirm')
})

test('normalizeBackspaces resolves backspace and DEL without clearing completed lines', () => {
  assert.equal(normalizeBackspaces('rm -rf /x\b'), 'rm -rf /')
  assert.equal(
    normalizeBackspaces('claude --dangerously-skip-permissionx\u007fs\n'),
    'claude --dangerously-skip-permissions\n',
  )
})

test('TypedLineTracker keeps per-scope buffers, resets on newline, and fails closed on overflow', () => {
  const tracker = new TypedLineTracker()
  const scopeA = '10:20'
  const scopeB = '10:21'

  assert.deepEqual(tracker.preview(scopeA, 'rm '), { text: 'rm ', overflow: false })
  assert.deepEqual(tracker.preview(scopeA, 'rm '), { text: 'rm ', overflow: false })
  tracker.commit(scopeA, 'rm ')

  // Typing in scopeB does not drop scopeA's accumulated buffer.
  tracker.commit(scopeB, 'hello ')
  assert.deepEqual(tracker.preview(scopeA, '-rf /'), { text: 'rm -rf /', overflow: false })
  assert.deepEqual(tracker.preview(scopeB, 'world'), { text: 'hello world', overflow: false })

  tracker.commit(scopeA, 'foo\b\b\bbar\n')
  assert.equal(tracker.preview(scopeA, '').text, '')

  // Exceeding TYPED_LINE_CAP fails closed until an unescaped newline clears the line.
  tracker.commit(scopeA, 'claude ' + ' '.repeat(TYPED_LINE_CAP + 20))
  assert.equal(tracker.preview(scopeA, '--yolo').overflow, true)
  tracker.commit(scopeA, '\n')
  assert.equal(tracker.preview(scopeA, 'hello').overflow, false)
})

test('new windows fit up to the limit without forgetting a pending line', () => {
  const tracker = new TypedLineTracker()
  const target = (windowId: number) => ({ appPid: 2, windowId })
  const reserved = (text: string) => text.includes('etapa reservada')

  assert.equal(tracker.isDenied(target(1), 'etapa ', reserved), false)
  tracker.commit('2:1', 'etapa ')
  for (let id = 2; id <= MAX_TRACKED_SCOPES; id++) {
    assert.equal(tracker.isDenied(target(id), 'Amostra', reserved), false)
    tracker.commit(`2:${id}`, 'Amostra')
  }
  assert.ok(MAX_TRACKED_SCOPES >= 65)
  assert.equal(tracker.isDenied(target(MAX_TRACKED_SCOPES + 1), 'Amostra', reserved), true)
  assert.equal(tracker.isDenied(target(1), 'reservada', reserved), true)
  tracker.commit('2:2', '\n')
  assert.equal(tracker.isDenied(target(MAX_TRACKED_SCOPES + 1), 'Amostra', reserved), false)
  assert.equal(tracker.isDenied(target(1), 'reservada', reserved), true)
})
