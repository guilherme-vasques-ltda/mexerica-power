import { globSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

import { partOf } from '../../../scripts/mexerica/db-tests.mjs'

// Rounded file times (ms) from Actions run 52806285310. Estimate the rest from
// Bun startup plus file size so new files participate without a timing entry.
const slow = {
  'src/mexerica/composio/connector-cards.test.tsx': 3700,
  'src/mexerica/personal-tasks/PersonalTasksPage.test.tsx': 3600,
  'src/components/channels/ChannelPane.lostSend.test.tsx': 3400,
  'src/mexerica/search/useSearchMessageReveal.test.tsx': 3200,
  'src/components/agent/panel/Composer.test.tsx': 2900,
  'src/mexerica/drive/DriveLibrary.test.tsx': 2300,
  'src/mexerica/skyberga/SkybergaSettings.v13.test.tsx': 2300,
  'src/mexerica/skyberga/SkybergaHudApp.test.tsx': 2200,
  'src/mexerica/skyberga/SkybergaHud.test.tsx': 2200,
  'src/mexerica/calendar/personalLayers.test.tsx': 2100,
  'src/mexerica/calendar/feature-check.test.tsx': 2000,
  'src/mexerica/berga/TowerView.test.tsx': 2000,
  'src/mexerica/skyberga/SkybergaSettings.test.tsx': 1900,
  'src/mexerica/mail/refresh.test.tsx': 1800,
  'src/dashboards/view/useDashboardData.test.tsx': 1800,
}
const weight = (file) => slow[file] ?? 180 + statSync(file).size / 40

// Every component test, each in its own `bun test` process: their `mock.module`
// registrations are process-wide. Found by name, so a new test runs without
// editing a shared list that every pull request appends to. `test-ui.mjs 2/3` runs
// the second of three parts, for one machine each: the tests wait in milliseconds,
// so they run one at a time and never share a machine's CPUs.
const [part, parts] = (process.argv[2] ?? '1/1').split('/').map(Number)

if (!(Number.isInteger(part) && Number.isInteger(parts) && part >= 1 && part <= parts)) {
  console.error('usage: test-ui.mjs [<part>/<parts>]')
  process.exit(2)
}

const suites = globSync('src/**/*.test.tsx')
  .map((file) => file.replaceAll('\\', '/'))
  .sort()
const files = parts === 1 ? suites : partOf(suites, weight, part, parts).sort()

const failed = []

for (const file of files) {
  const { status } = spawnSync('bun', ['test', file], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })

  if (status !== 0) failed.push(file)
}

if (failed.length > 0) {
  console.error(
    `\n${String(failed.length)} of ${String(files.length)} component test files failed:`,
  )
  for (const file of failed) console.error(`  ${file}`)
  process.exit(1)
}
