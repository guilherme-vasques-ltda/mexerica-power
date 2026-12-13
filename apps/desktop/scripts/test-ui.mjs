import { globSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

// Every component test, each in its own `bun test` process: their `mock.module`
// registrations are process-wide. Found by name, so a new test runs without
// editing a shared list that every pull request appends to.
const files = globSync('src/**/*.test.tsx')
  .map((file) => file.replaceAll('\\', '/'))
  .sort()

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
