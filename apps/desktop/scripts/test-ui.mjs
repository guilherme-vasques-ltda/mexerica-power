import { globSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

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

const files = globSync('src/**/*.test.tsx')
  .map((file) => file.replaceAll('\\', '/'))
  .sort()
  .filter((_, index) => index % parts === part - 1)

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
