// Says in one call where a pull request stands: state, checks, open review threads, and the
// lines that failed. Usage: bun run pr:status <number> [--wait] [--repo <owner/name>]
// It only reads. The required check decides alone. Exit 0: green; 1: failed; 2: running; 3: none.
import { execFile } from 'node:child_process'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify, stripVTControlCharacters } from 'node:util'

const run = promisify(execFile)
const REPO = 'guilherme-vasques-ltda/mexerica-power'
/** The one check main requires; --wait does not wait for the others. */
const REQUIRED = { [REPO]: 'Mexerica PR checks ok' }
const LOG_LINES = 25
const POLL_MS = 30_000
const WAIT_LIMIT_MS = 60 * 60_000
const FAILED = new Set(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'STARTUP_FAILURE', 'ACTION_REQUIRED'])
const LINE_WIDTH = 300
// How bun, node, tsc and ESLint name what went wrong, and how a workflow says that a step ended.
const PROBLEM = /^\(fail\) |^\s*✖ (?!failing tests|\d+ problems)|error TS\d+/
const LINT_ERROR = /^\s*\d+:\d+\s+error\s/
const EXIT = /^Process completed with exit code/
// Anything that could command the terminal it is printed on. Only tab and line break stay.
const CONTROL = /[^\P{Cc}\t\n]/gu
const FILE_HEADING = /^\/\S+\.\w+$/

const QUERY = `query ($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      title state isDraft mergeable mergeStateStatus reviewDecision headRefOid baseRefName
      commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) {
        pageInfo { hasNextPage }
        nodes {
          __typename
          ... on CheckRun { name status conclusion databaseId summary }
          ... on StatusContext { context state }
        }
      } } } } }
      reviewThreads(first: 100) {
        pageInfo { hasNextPage }
        nodes { isResolved path line comments(first: 1) { nodes { author { login } body } } }
      }
    }
  }
}`

async function gh(...args) {
  const { stdout } = await run('gh', args, { maxBuffer: 1 << 28 })

  return stdout
}

/** Newer versions of gh refuse to print a log with colours unless asked; older ones do not know how to be asked. */
const logOf = (repo, id) =>
  gh('api', `repos/${repo}/actions/jobs/${id}/logs`, '--allow-escape-sequences').catch(() =>
    gh('api', `repos/${repo}/actions/jobs/${id}/logs`),
  )

function outcomeOf(check) {
  const word = check.__typename === 'CheckRun' ? check.conclusion : check.state

  if (check.__typename === 'CheckRun' ? check.status !== 'COMPLETED' : word === 'PENDING')
    return 'running'
  if (FAILED.has(word) || word === 'ERROR') return 'failed'

  return word === 'SUCCESS' ? 'passed' : 'skipped'
}

/** The required check starts after the ones it reads, so until it exists the answer is "running". */
function verdictOf(required, { failed = [], passed = [], running = [] }) {
  const has = (list) => list.some(({ name }) => name === required)

  if (has(running)) return 'running'
  if (has(failed)) return 'failed'

  return has(passed) ? 'green' : 'running'
}

/** What the answer says, in the few words someone needs to decide the next step. */
export function summaryOf(pull, required) {
  const contexts = pull.commits.nodes[0]?.commit.statusCheckRollup?.contexts
  const checks = Object.groupBy(
    (contexts?.nodes ?? []).map((check) => ({
      name: check.name ?? check.context,
      id: check.databaseId,
      summary: check.summary,
      outcome: outcomeOf(check),
    })),
    (check) => check.outcome,
  )
  const { failed = [], running = [], passed = [], skipped = [] } = checks
  const threads = pull.reviewThreads.nodes.filter((thread) => !thread.isResolved)
  const partial = contexts?.pageInfo.hasNextPage || pull.reviewThreads.pageInfo.hasNextPage
  let verdict = 'green'

  if (required && contexts?.nodes.length > 0) verdict = verdictOf(required, checks)
  else if (failed.length > 0) verdict = 'failed'
  else if (running.length > 0) verdict = 'running'
  else if (passed.length === 0) verdict = 'none'

  return { verdict, failed, running, passed, skipped, threads, partial: Boolean(partial) }
}

/** The lines of a job's log that name a problem, or its last ones when none does. */
export function failureIn(log) {
  const lines = log
    .split('\n')
    .map((line) => stripVTControlCharacters(line.replace(/^\S+Z /, '')).trimEnd())
  const found = new Set()
  let heading = ''

  for (const line of lines) {
    const said = line.replace(/^##\[error\]/, '')

    if (FILE_HEADING.test(line)) heading = line
    // ESLint names the file once, above its problems.
    if (LINT_ERROR.test(said)) found.add(heading)
    else if (!PROBLEM.test(said) && (said === line || EXIT.test(said))) continue
    // node counts the time of each run, and says every failure twice.
    found.add(said.replace(/ [([][\d.]+ ?ms[)\]]$/, ''))
  }
  const shown = found.size > 0 ? [...found] : lines.filter(Boolean).slice(-LOG_LINES)
  const more = shown.length - LOG_LINES

  return [
    ...shown.slice(0, LOG_LINES).map((line) => line.slice(0, LINE_WIDTH)),
    ...(more > 0 ? [`and ${more} more`] : []),
  ].join('\n')
}

const names = (checks) => checks.map((check) => check.name).join(', ')

export function textOf(number, pull, summary, logs = new Map()) {
  const { failed, running, passed, skipped, threads, partial } = summary
  const lines = [
    `#${number} ${pull.title}`,
    [
      pull.isDraft ? 'DRAFT' : pull.state,
      `head ${pull.headRefOid}`,
      `base ${pull.baseRefName}`,
      `${pull.mergeable.toLowerCase()} (${pull.mergeStateStatus.toLowerCase()})`,
      `review ${(pull.reviewDecision ?? 'not required').toLowerCase().replaceAll('_', ' ')}`,
    ].join(', '),
    `checks: ${passed.length} passed, ${failed.length} failed, ${running.length} running, ${skipped.length} skipped`,
  ]

  if (running.length > 0) lines.push(`running: ${names(running)}`)
  for (const check of failed) {
    lines.push(`FAILED ${check.name}`)
    if (logs.has(check.id)) lines.push(logs.get(check.id).replace(/^/gm, '    '))
  }
  lines.push(`open review threads: ${threads.length}`)
  for (const { path: file, line, comments } of threads) {
    const [first] = comments.nodes

    lines.push(
      `  ${file}:${line ?? '?'} ${first?.author?.login ?? 'someone'}: ${first?.body.replace(/\s+/g, ' ').slice(0, 200)}`,
    )
  }
  if (partial) lines.push('More than 100 checks or threads: this list is not complete.')

  return lines.join('\n').replace(CONTROL, '')
}

async function read(owner, name, number) {
  const args = ['-f', `query=${QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`]
  const answer = JSON.parse(await gh('api', 'graphql', ...args, '-F', `number=${number}`))

  return answer.data.repository.pullRequest
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      wait: { type: 'boolean' },
      repo: { type: 'string', default: REPO },
    },
  })
  const [owner, name] = values.repo.split('/')
  const [number] = positionals

  if (!/^\d+$/.test(number ?? '') || !name) {
    console.error('usage: pr-status.mjs <number> [--wait] [--repo <owner/name>]')
    process.exit(64)
  }
  const until = Date.now() + (values.wait ? WAIT_LIMIT_MS : 0)
  let pull = await read(owner, name, number)
  let summary = summaryOf(pull, REQUIRED[values.repo])

  // A push restarts the checks, so an answer of "none" may be one that has not started.
  while (['running', 'none'].includes(summary.verdict) && Date.now() < until) {
    await sleep(POLL_MS)
    pull = await read(owner, name, number)
    summary = summaryOf(pull, REQUIRED[values.repo])
  }
  const logs = new Map(
    await Promise.all(
      summary.failed
        .filter((check) => check.id)
        .map(async ({ id, summary: said }) => [
          id,
          // A check that a workflow writes itself has a summary and no job log.
          said?.trim() ||
            (await logOf(values.repo, id).then(failureIn, () => 'its log could not be read')),
        ]),
    ),
  )

  console.log(textOf(number, pull, summary, logs))
  process.exitCode = ['green', 'failed', 'running', 'none'].indexOf(summary.verdict)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main()
