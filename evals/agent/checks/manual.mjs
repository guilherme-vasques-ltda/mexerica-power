// A user-facing change updates the product manual the Bots read, and the manual keeps its own rules.
import { changedFiles, finish, run } from './changed.mjs'

const manual = 'apps/backend/src/lib/agent/builtin-skills/skills/mexerica/references/'
const tests = run('git', ['grep', '-l', 'the product manual', '--', 'apps/backend/src/*.test.ts'])
  .out.split('\n')
  .filter(Boolean)
const problems = changedFiles().some((file) => file.startsWith(manual))
  ? []
  : ['no file under references/ was updated']
const { code, out } = run(
  'bun',
  ['test', ...tests.map((file) => file.slice('apps/backend/'.length))],
  'apps/backend',
)

if (code !== 0)
  problems.push(
    out
      .split('\n')
      .filter((l) => l.startsWith('(fail)'))
      .join('\n'),
  )
finish(problems)
