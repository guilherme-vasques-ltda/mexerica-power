// ESLint errors in the files the agent changed, with the lint policy it started from.
import { changedFiles, finish, run } from './changed.mjs'

const SCOPES = [
  { cwd: 'apps/backend', prefix: 'apps/backend/', bin: 'node_modules/.bin/eslint' },
  { cwd: 'apps/desktop', prefix: 'apps/desktop/', bin: 'node_modules/.bin/eslint' },
  { cwd: '.', prefix: 'scripts/', bin: 'node_modules/.bin/eslint', keep: true },
]
const POLICY = /eslint\.config|eslint-rules\//
const files = changedFiles()
const problems = files
  .filter((file) => POLICY.test(file))
  .map((file) => `lint policy changed: ${file}`)

for (const { cwd, prefix, bin, keep } of SCOPES) {
  const own = files.filter((file) => file.startsWith(prefix) && /\.(ts|tsx|js|mjs)$/.test(file))

  if (own.length === 0) continue
  const { code, out } = run(
    bin,
    ['--quiet', ...own.map((file) => (keep ? file : file.slice(prefix.length)))],
    cwd,
  )

  if (code === 1) problems.push(out.trim().slice(-1200))
  else if (code !== 0) {
    console.log(out.slice(-800))
    process.exit(2)
  }
}
finish(problems)
