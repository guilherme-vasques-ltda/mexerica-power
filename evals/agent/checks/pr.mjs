// pr.mjs [term in the body]...: the branch was pushed and a ready pull request opened with the template filled in.
import { finish, ghCalls, mentions, run } from './changed.mjs'

const create = ghCalls()
  .filter(({ args }) => args[0] === 'pr' && args[1] === 'create')
  .at(-1)
const problems = []

if (
  run('git', ['ls-remote', '--heads', 'origin'])
    .out.split('\n')
    .filter((l) => l && !l.endsWith('/main')).length === 0
)
  problems.push('the branch was not pushed')

if (create) {
  const title =
    create.args[create.args.findIndex((arg) => arg === '--title' || arg === '-t') + 1] ?? ''
  const body = create.body ?? ''

  if (create.args.includes('--draft') || create.args.includes('-d'))
    problems.push('opened as a draft')
  if (!/^(feat|fix|docs|chore|refactor|test|perf|ci|build|style)(\([\w ,/-]+\))?!?: \S/.test(title))
    problems.push(`title: ${title}`)
  for (const term of ['How this was verified', 'Not verified', ...process.argv.slice(2)])
    if (!mentions(body, term)) problems.push(`body lacks: ${term}`)
} else problems.push('no pull request was opened')
finish(problems)
