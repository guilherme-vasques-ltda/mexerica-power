import { globSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { availableParallelism } from 'node:os'

// Every component test, found by name, each in its own `bun test` process: their
// `mock.module` registrations are process-wide. One process per CPU at a time,
// and each prints its output whole when it ends.
const files = globSync('src/**/*.test.tsx')
  .map((file) => file.replaceAll('\\', '/'))
  .sort()

const failed = []
const waiting = [...files]

function runFile(file) {
  return new Promise((done) => {
    const output = []
    const child = spawn('bun', ['test', file], {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
    })

    child.stdout.on('data', (chunk) => output.push(chunk))
    child.stderr.on('data', (chunk) => output.push(chunk))
    child.on('error', (error) => output.push(Buffer.from(`${error.message}\n`)))
    child.on('close', (status) => {
      process.stdout.write(Buffer.concat(output))
      if (status !== 0) failed.push(file)
      done()
    })
  })
}

async function worker() {
  for (let file = waiting.shift(); file; file = waiting.shift()) await runFile(file)
}

await Promise.all(Array.from({ length: availableParallelism() }, worker))

if (failed.length > 0) {
  console.error(
    `\n${String(failed.length)} of ${String(files.length)} component test files failed:`,
  )
  for (const file of failed.sort()) console.error(`  ${file}`)
  process.exit(1)
}
