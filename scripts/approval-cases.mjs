#!/usr/bin/env node
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// `bun run check:approvals`: every way an approval once showed less than it did, or was skipped.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const BUN = ['bun', 'test']
const NODE = ['node', '--test']

// A new case goes in `cards.json` (what a card shows) or `calls.json` (what must ask), next to
// `approval-cases.test.ts`; one that needs its own setup, in this list.
export const CHECKS = [
  [
    'what each card shows, and when it offers Approve',
    'apps/desktop',
    BUN,
    'src/mexerica/approvals/approval-cases.test.tsx',
  ],
  [
    'no approval or question folds into a background line',
    'apps/desktop',
    NODE,
    'src/mexerica/berga/quiet-wakes/quietWakes.test.ts',
  ],
  [
    'cards of files, explanations and older servers',
    'apps/desktop',
    BUN,
    'src/mexerica/approvals/what-it-asks.test.tsx',
  ],
  [
    'an approval in the Inbox, its scroll and its clicks',
    'apps/desktop',
    BUN,
    'src/views/inbox/unsentAnswers.test.tsx',
  ],
  [
    'calls that must ask, and what one yes covers',
    'apps/backend',
    BUN,
    'src/mexerica/approval-cases/approval-cases.test.ts',
  ],
  [
    'ordinary calls that must not ask',
    'apps/backend',
    BUN,
    'src/mexerica/destinations/guard.test.ts',
  ],
  [
    'nothing runs before the person approves the plan',
    'apps/backend',
    BUN,
    'src/mexerica/plan-first/lock.test.ts',
  ],
  [
    'every file of a change, or none',
    'apps/backend',
    BUN,
    'src/mexerica/file-approval/changes.test.ts',
  ],
  [
    'two calls under one id',
    'apps/backend',
    BUN,
    'src/mexerica/dispatched-tool/repeated-id.test.ts',
  ],
  [
    'requests over the size limit',
    'apps/backend',
    BUN,
    'src/lib/claude-code-preview/runtime-execution-snapshot-size.test.ts',
  ],
  ['a batch shows every text it sends', 'apps/backend', BUN, 'src/mexerica/images/relay.test.ts'],
  [
    'a copy never loses its limits',
    'apps/backend',
    BUN,
    'src/mexerica/automation-copy/policy.test.ts',
  ],
  [
    'a request never takes the input of another call',
    'apps/runtime',
    NODE,
    'test/mexerica-opencode-call-first.test.mjs',
  ],
  [
    'who a call that goes through another tool really is',
    'apps/backend',
    BUN,
    'src/mexerica/dispatched-tool/dispatched-tool.test.ts',
  ],
  [
    'Enter sends nothing the person had no time to see',
    'apps/desktop',
    BUN,
    'src/mexerica/skyberga/PointAndAskCard.test.tsx',
  ],
  [
    'a yes given before the server changed',
    'apps/backend',
    BUN,
    'src/mexerica/decision-cards/resumed-wait.mongo.test.ts',
  ],
  [
    'a waiting skill update holds only its own files',
    'apps/backend',
    BUN,
    'src/mexerica/skill-links/update-safety.mongo.test.ts',
  ],
  [
    'a report with nobody there goes only to the chat that gave the work',
    'apps/backend',
    BUN,
    'src/mexerica/berga/dispatch-report-approval.mongo.test.ts',
  ],
].map(([what, app, runner, file]) => ({ what, app, runner, file }))

function run({ what, app, runner: [command, ...args], file }) {
  const { status, error, stdout, stderr } = spawnSync(command, [...args, `./${file}`], {
    cwd: path.join(ROOT, app),
    encoding: 'utf8',
    shell: process.platform === 'win32',
  })

  console.log(`${status === 0 ? 'ok  ' : 'FAIL'}  ${what} (${app}/${file})`)
  if (status === 0) return true
  const lines = `${stdout ?? ''}${stderr ?? ''}${error?.message ?? ''}`.split('\n')

  console.log(
    lines
      .filter((line) => line && !/^\(pass\)|^✔|^\{"ts"/u.test(line))
      .slice(-30)
      .join('\n'),
  )

  return false
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const checks = CHECKS.filter(
    ({ file }) => process.env.TEST_MONGODB_URI || !file.includes('.mongo.'),
  )
  const failed = checks.filter((check) => !run(check)).length
  const left = CHECKS.length - checks.length

  console.log(`\n${checks.length} checks, ${failed} failed.`)
  if (left > 0) console.log(`${left} more need TEST_MONGODB_URI and were not run. CI runs them.`)
  process.exit(failed ? 1 : 0)
}
