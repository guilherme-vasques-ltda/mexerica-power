// Throwaway rehearsal, never merged: builds the installer of this commit, installs it and runs
// scripts/e2e/continuity-installed.ts on it.
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const out = resolve(process.argv[process.argv.indexOf('--saida') + 1])
const repo = join(process.env.RUNNER_TEMP, 'repo')

execFileSync(
  'git',
  ['clone', '-q', '--depth', '1', '--branch', process.env.GITHUB_REF_NAME, `https://github.com/${process.env.GITHUB_REPOSITORY}.git`, repo],
  { stdio: 'inherit' },
)
execFileSync(process.execPath, ['scripts/e2e/pi-installed-ci.mjs', '--out', out, '--build', '--continuity'], {
  cwd: repo,
  stdio: 'inherit',
})
