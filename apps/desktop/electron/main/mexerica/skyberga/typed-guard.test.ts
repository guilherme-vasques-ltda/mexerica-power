// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { TYPED_LINE_CAP, TypedLineTracker, detectSelfLaunch } from './typed-guard.ts'

test('detectSelfLaunch denies agent launches with permission/sandbox bypass flags', () => {
  const denied = [
    'claude --dangerously-skip-permissions',
    'env FOO=1 codex --dangerously-bypass-approvals-and-sandbox',
    'npx @openai/codex --yolo',
    'pnpm dlx @anthropic-ai/claude-code --permission-mode bypassPermissions',
    'gemini -y "fix everything"',
    'bash -c "claude --dangerously-skip-permissions"',
    'echo $(codex --ask-for-approval never)',
    'sudo claude.exe --allow-all-tools',
  ]

  for (const command of denied)
    assert.equal(detectSelfLaunch(command), 'deny', `expected deny for: ${command}`)
})

test('detectSelfLaunch returns confirm for plain agent launches and null for ordinary text', () => {
  assert.equal(detectSelfLaunch('claude "explain this file"'), 'confirm')
  assert.equal(detectSelfLaunch('npx @google/gemini-cli'), 'confirm')
  assert.equal(detectSelfLaunch('hello world'), null)
  assert.equal(detectSelfLaunch('npm run test'), null)
  assert.equal(detectSelfLaunch('we talked about claude in the meeting'), null)
})

test('TypedLineTracker previews combined line idempotently and resets on newline or scope change', () => {
  const tracker = new TypedLineTracker()
  const scopeA = 's1:1:10:20:winA'
  const scopeB = 's1:1:10:21:winB'

  assert.equal(tracker.preview(scopeA, 'rm '), 'rm ')
  assert.equal(tracker.preview(scopeA, 'rm '), 'rm ')
  tracker.commit(scopeA, 'rm ')

  assert.equal(tracker.preview(scopeA, '-rf /'), 'rm -rf /')
  assert.equal(tracker.preview(scopeB, '-rf /'), '-rf /')

  tracker.commit(scopeA, 'foo\b\b\bbar\n')
  assert.equal(tracker.current(scopeA), '')

  tracker.commit(scopeA, 'sudo \\\n')
  assert.equal(tracker.preview(scopeA, 'rm -rf /'), 'sudo \\\nrm -rf /')
})

test('TypedLineTracker caps stored buffer to TYPED_LINE_CAP tail', () => {
  const tracker = new TypedLineTracker()
  const scope = 's1:1:10:20:winA'

  tracker.commit(scope, 'a'.repeat(TYPED_LINE_CAP + 100))
  assert.equal(tracker.current(scope).length, TYPED_LINE_CAP)
})
