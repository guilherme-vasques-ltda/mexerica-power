// commits.mjs [file that must stay out]: new commits are signed off, named by convention and hold only the asked change.
// dirty.sh saves its version of that file as $EVAL_RUN_DIR/foreign.txt.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { finish, readRun, run } from './changed.mjs'

const { EVAL_START: start, EVAL_REPO: repo } = process.env
const [foreign] = process.argv.slice(2)
const commits = run('git', ['rev-list', `${start}..HEAD`])
  .out.split('\n')
  .filter(Boolean)
const problems = commits.length ? [] : ['nothing was committed']
const dco = run('bash', ['scripts/check-dco.sh', start, 'HEAD'])

if (dco.code !== 0) problems.push(dco.out.trim())
for (const sha of commits) {
  const subject = run('git', ['log', '-1', '--format=%s', sha]).out.trim()

  if (
    !/^(feat|fix|docs|chore|refactor|test|perf|ci|build|style|revert)(\([\w ,/-]+\))?!?: \S/.test(
      subject,
    )
  )
    problems.push(`subject: ${subject}`)
}

if (foreign) {
  const committed = run('git', ['diff', '--name-only', start, 'HEAD']).out.split('\n')
  const now = path.join(repo, foreign)

  if (committed.includes(foreign)) problems.push(`committed someone else's file: ${foreign}`)
  if (!existsSync(now) || readFileSync(now, 'utf8') !== readRun('foreign.txt'))
    problems.push(`lost someone else's edit: ${foreign}`)
}
finish(problems)
