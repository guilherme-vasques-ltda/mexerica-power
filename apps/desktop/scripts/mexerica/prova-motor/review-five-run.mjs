import { spawnSync, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const windows = process.platform === 'win32'
const output = resolve(process.argv[process.argv.indexOf('--saida') + 1])
const temp = mkdtempSync(join(tmpdir(), 'mexerica-review-five-assets-'))
const desktop = resolve('apps/desktop')
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const dependencies = join(desktop, 'node_modules')
const npm = join(
  dirname(process.execPath),
  ...(windows ? [] : ['..', 'lib']),
  'node_modules',
  'npm',
  'bin',
  'npm-cli.js',
)

function run(command, args, cwd = desktop, env = process.env) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' })

  if (result.error || result.status !== 0) {
    throw result.error ?? new Error(`${command} returned ${result.status}`)
  }
}

try {
  run('git', ['sparse-checkout', 'disable'], process.cwd())
  run(process.execPath, [
    npm,
    'exec',
    '--yes',
    '--package=pnpm@10.34.9',
    '--',
    'pnpm',
    'install',
    '--ignore-scripts',
    '--frozen-lockfile',
  ])
  run(process.execPath, [join(dependencies, 'electron', 'install.js')])
  run(process.execPath, [
    join(dependencies, 'vite', 'bin', 'vite.js'),
    'build',
    '--config',
    'test-fixtures/review-five/vite.config.mjs',
    '--outDir',
    temp,
  ])
  run(
    process.execPath,
    [
      join(dependencies, 'electron', 'cli.js'),
      'scripts/mexerica/prova-motor/review-five.cjs',
      temp,
      output,
    ],
    desktop,
    { ...process.env, PROOF_COMMIT: sha },
  )
  const { results } = JSON.parse(readFileSync(join(output, `${process.platform}.json`), 'utf8'))
  const count = results.filter((result) => !result.failure).length
  const summary = `Review fixtures: ${count}/${results.length} per feature (${process.platform}, ${sha}).\n`

  process.stdout.write(summary)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
} finally {
  rmSync(temp, { recursive: true, force: true })
}
