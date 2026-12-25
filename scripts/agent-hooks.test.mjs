// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { test } from 'node:test'

import { warningFor } from './agent-hooks/after-edit.mjs'
import { lacksSignoff, missingFromBody } from './agent-hooks/before-ship.mjs'

const file = '/repo/apps/backend/src/mexerica/projects/routes.ts'
const lines = (count) => 'x\n'.repeat(count)

test('an edit that takes a file past 300 lines is reported, 300 is fine', () => {
  assert.equal(warningFor(file, lines(300), lines(298)), null)
  assert.match(warningFor(file, lines(301), lines(298)), /301 lines/u)
  assert.match(warningFor(file, lines(320), null), /320 lines/u)
})

test('tests, known exceptions and unlinted files are left alone', () => {
  assert.equal(warningFor(file.replace('.ts', '.test.ts'), lines(900), null), null)
  assert.equal(warningFor(file, lines(420), lines(410)), null)
  assert.equal(warningFor('/repo/docs/releases.md', lines(900), null), null)
})

test('a commit needs the sign-off wherever the flag is', () => {
  for (const signed of [
    'git commit -s -m "fix: x"',
    'git add a.ts && git commit -m "fix: x" -s',
    'git commit -sm "fix: x"',
    'git -C repo commit --signoff -F msg.txt',
    'git commit -m "fix: x\n\nSigned-off-by: Ana <ana@example.com>"',
    'git log --grep commit',
    'git commit-tree HEAD',
  ]) {
    assert.equal(lacksSignoff(signed), false, signed)
  }

  for (const unsigned of [
    'git commit -m "fix: x"',
    'git add a.ts && git commit -m "fix: use -s flag"',
    'git -c user.name=x commit -F - <<EOF\nfix: x\nEOF',
  ]) {
    assert.equal(lacksSignoff(unsigned), true, unsigned)
  }
})

test('a pull request text keeps the headings of the template', () => {
  const template = '## Summary\n\n## How this was verified\n'
  const full = '## Summary\nx\n## How this was verified\n- **Not verified:** y'

  assert.deepEqual(missingFromBody(full, template, ['docs/a.md']), [])
  assert.deepEqual(missingFromBody('fixes it', template, []), [
    '## Summary',
    '## How this was verified',
    'Not verified',
  ])
  assert.deepEqual(missingFromBody(full, template, ['apps/desktop/src/App.tsx']), ['DESIGN.md'])
})

const answer = (input) => {
  const hook = path.join(import.meta.dirname, 'agent-hooks/before-ship.mjs')
  const { stdout } = spawnSync('node', [hook], {
    input: JSON.stringify({ tool_input: input }),
    encoding: 'utf8',
  })

  return stdout ? JSON.parse(stdout).hookSpecificOutput : null
}

test('the hook refuses in the form Claude Code understands, and stays quiet otherwise', () => {
  assert.equal(answer({ command: 'git status' }), null)
  assert.equal(answer({ command: 'gh pr view 3 --json title' }), null)
  assert.equal(answer({ command: 'git commit -m "fix: x"' }).permissionDecision, 'deny')
  assert.match(
    answer({ command: 'gh pr create --title "fix: x" --body "y"' }).permissionDecisionReason,
    /How this was verified/u,
  )
  assert.match(
    answer({ title: 'fix: x', body: 'y' }).permissionDecisionReason,
    /pull_request_template/u,
  )
})
