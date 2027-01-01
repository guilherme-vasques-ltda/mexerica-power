// During a swap the version before runs on the same database (MEP-2656). Removing an index takes two
// releases: one that stops using it, and a later one that drops it and is written here.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'

const ROOT = resolve(import.meta.dirname, '..')
const APPROVED = [
  // A person's own change to their own database, not the server's.
  'apps/backend/src/lib/database-change/run.ts',
  // Before this rule. A new entry says in its pull request which release stopped using the index.
  'apps/backend/src/lib/agent/auto-mode/store.ts',
  'apps/backend/src/lib/agent/db/events.ts',
  'apps/backend/src/lib/agent/devices/device-grants.ts',
  'apps/backend/src/lib/agent/memory-native/store/indexes.ts',
  'apps/backend/src/lib/claude-code-preview/runtime-metrics-store.ts',
  'apps/backend/src/mexerica/cloud-stock/store.ts',
  'apps/backend/src/mexerica/composio-connections.ts',
  'apps/backend/src/mexerica/composio-id-case.ts',
  'apps/backend/src/mexerica/computer-wait/store.ts',
  'apps/backend/src/mexerica/drive/document-indexes.ts',
  'apps/backend/src/mexerica/official-mcp/store.ts',
  'apps/backend/src/models/indexes-core.ts',
  'apps/backend/src/models/indexes.ts',
]

test('no server drops an index or renames a collection outside the approved list', () => {
  const files = execFileSync(
    'git',
    ['ls-files', 'apps/backend/src/**/*.ts', 'apps/backend/src/*.ts'],
    {
      cwd: ROOT,
      encoding: 'utf8',
    },
  )
    .split('\n')
    .filter((file) => file && !/\.test\.ts$/.test(file))
  const removing = files.filter((file) =>
    /\.(dropIndex|dropIndexes|renameCollection|dropCollection|dropDatabase)\(/.test(
      readFileSync(resolve(ROOT, file), 'utf8'),
    ),
  )

  assert.deepEqual(removing.toSorted(), APPROVED.toSorted())
})
