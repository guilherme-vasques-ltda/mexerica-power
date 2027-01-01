// Run from apps/backend. Every runner makes the same plan from the full lists.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { partOf } from '../../../../scripts/mexerica/db-tests.mjs'

const [directory, partArg, partsArg] = process.argv.slice(2)
const part = Number(partArg)
const parts = Number(partsArg)
const workers = 4

if (!Number.isInteger(part) || !Number.isInteger(parts) || part < 1 || part > parts)
  throw new Error('Expected a shard number between 1 and the number of shards')

// Rounded seconds from Bun JUnit suite times. Only the slow outliers need weights.
const seconds = {
  'src/mexerica/voice/relay/socket.test.ts': 48,
  'src/lib/agent/session-queue.test.ts': 45,
  'src/mexerica/secrets/line-start-keys.test.ts': 17,
  'src/lib/claude-code-preview/runtime-file-program.test.ts': 12,
  'src/routes/auth-social.test.ts': 12,
  'src/lib/agent/tools-team-skills.e2e.test.ts': 12,
  'src/lib/agent/skill-store/skills-s3.test.ts': 11,
  'src/lib/cron-v4.test.ts': 11,
  'src/mexerica/bot-deletion/coverage.test.ts': 11,
  'src/mexerica/gcp-compute.test.ts': 11,
  'src/lib/claude-code-preview/runtime-login.test.ts': 11,
  'src/lib/claude-code-preview/runtime-session-home.test.ts': 10,
  'src/lib/test/mock-module-guard.test.ts': 9,
  'src/mexerica/gmail-review-script.test.ts': 9,
  'src/routes/teams/migration-import.test.ts': 9,
  'src/lib/claude-code-preview/session-execution-state.test.ts': 8,
  'src/lib/agent/builtin-skills/credential-file-scripts.test.ts': 8,
  'src/lib/redis-wedge.test.ts': 8,
  'src/lib/agent/run-store.test.ts': 7,
  'src/routes/auth-sessions.test.ts': 7,
  'src/lib/secrets/scan.test.ts': 7,
  'src/lib/agent/skill-store/merge.test.ts': 7,
  'src/mexerica/decision-cards/pause-when-shown.test.ts': 6,
  'src/mexerica/computer-access/command-approval-bot-chat.test.ts': 6,
  'src/routes/team-webhooks.test.ts': 6,
  'src/lib/slack/mrkdwn.test.ts': 6,
  'src/lib/agent/devices/upload.test.ts': 6,
  'src/lib/identity/account-readiness.test.ts': 6,
  'src/mexerica/direct-connector-write-routes.test.ts': 6,
  'src/lib/claude-code-preview/runtime-login-control.test.ts': 6,
}

// Isolated files pay for a new process and app setup (Actions run 52806285310).
const isolatedSeconds = {
  'src/routes/reserved-access.test.ts': 5,
  'src/index-app.boot.test.ts': 4,
  'src/lib/websocket.test.ts': 3.5,
  'src/routes/route-access.test.ts': 3.5,
  'src/routes/agent-token-channel-connections.test.ts': 3,
  'src/routes/agent-token-binding-access.test.ts': 3,
  'src/routes/agent-token-team-connections.test.ts': 3,
  'src/routes/teams-usage-query-access.test.ts': 3,
}

function split(name, count, weight) {
  const files = readFileSync(join(directory, name), 'utf8').split('\n').filter(Boolean)
  const groups = Array.from({ length: count }, (_, i) => partOf(files, weight, i + 1, count))
  const assigned = groups.flat()

  const remaining = new Set(files)

  if (
    !assigned.every((file) => remaining.delete(file)) ||
    remaining.size ||
    assigned.length !== files.length
  )
    throw new Error('Missing or duplicate files in ' + name)
  if (!groups.every((group) => group.length > 0)) throw new Error('Empty group in ' + name)

  return groups
}

// Balance all parallel workers together, then the serial tail on each machine.
const shared = split('shared', parts * workers, (file) => seconds[file] ?? 0.2)
const isolated = split('isolated', parts, (file) => isolatedSeconds[file] ?? 2)

for (let i = 0; i < workers; i++) {
  const group = shared[i * parts + part - 1]

  writeFileSync(join(directory, 'shared-' + String(i)), group.sort().join('\n') + '\n')
}
writeFileSync(join(directory, 'serial'), isolated[part - 1].sort().join('\n') + '\n')
