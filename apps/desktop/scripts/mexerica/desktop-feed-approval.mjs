import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

import paths from './desktop-feed-approval-paths.json' with { type: 'json' }

const WORKFLOW = 'mexerica-envio-desktop.yml'
export const PUBLICATION_JOB = 'Sign and publish the approved Desktop update'
const SHA = /^[a-f0-9]{40}$/u
const ID = /^[1-9]\d{0,19}$/u
const PAGE_SIZE = 100
/** Desktop 0.183.0, the last version sent before these approvals. Comparing from it only shows more. */
const FIRST_SOURCE = 'abd5cbe2f0132ba83b02309ebf96a888aec5ee61'
const exact = (value, pattern) => typeof value === 'string' && pattern.exec(value)?.[0] === value

export function desktopReceiptAttempt(command, currentAttempt, originalAttempt) {
  if (!exact(currentAttempt, ID)) throw new Error('Desktop run attempt is missing')
  const attempt = command === 'receipt' ? currentAttempt : originalAttempt

  if (attempt !== '1')
    throw new Error('Desktop publication and its retries require the first complete receipt')

  return attempt
}

async function* listed(get, path, field) {
  for (let page = 1; ; page++) {
    const items = (await get(`${path}&per_page=${PAGE_SIZE}&page=${page}`))[field]

    yield* items
    if (items.length < PAGE_SIZE) return
  }
}

/** The newest other release whose protected job ran in any attempt. A refused job never gets a runner. */
async function lastApproved(runId, get) {
  const runs = `/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&branch=main`

  for await (const run of listed(get, runs, 'workflow_runs')) {
    if (String(run.id) === runId) continue
    for await (const job of listed(get, `/actions/runs/${run.id}/jobs?filter=all`, 'jobs')) {
      if (job.name !== PUBLICATION_JOB || !job.runner_id) continue
      if (
        run.path !== `.github/workflows/${WORKFLOW}` ||
        run.event !== 'workflow_dispatch' ||
        run.head_branch !== 'main' ||
        job.run_id !== run.id ||
        job.head_sha !== run.head_sha ||
        !exact(run.head_sha, SHA)
      )
        throw new Error('Previous Desktop approval has unexpected provenance')

      // The title is the workflow's run-name, which holds the commit of the app that was approved.
      const source = /^Desktop ([a-f0-9]{40})$/u.exec(run.display_title)?.[1]

      return { sha: run.head_sha, run: String(run.id), source }
    }
  }

  return null
}

function diffTools(base, head, git) {
  if (!git(['rev-list', '--first-parent', head]).toString('utf8').split('\n').includes(base))
    throw new Error('Approved Desktop tools are not in the first-parent history')
  const diff = ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-color']
  const range = [base, head, '--', ...paths]
  const patch = git([...diff, '--binary', ...range])
  const names = (args) =>
    [...new Set(git(args).toString('utf8').split('\0').filter(Boolean))].sort()
  const files = names([...diff, '--name-only', '-z', ...range])
  // The diff compares only both ends; a file added and removed in between shows only in the log.
  const log = ['log', '--first-parent', '-m', '--no-renames', '--format=', '--name-only', '-z']
  const undone = names([...log, `${base}..${head}`, '--', ...paths]).filter(
    (file) => !files.includes(file),
  )

  if ([...files, ...undone].some((file) => !/^[A-Za-z0-9/_.-]{1,300}$/u.test(file)))
    throw new Error('Cannot represent the changed Desktop release paths in the receipt')

  return { files, undone, digest: createHash('sha256').update(patch).digest('hex') }
}

export async function desktopToolsApproval({
  runId,
  head,
  bootstrap,
  get,
  git = (args) =>
    execFileSync('git', args, {
      cwd: new URL('../../../../', import.meta.url),
      maxBuffer: 16 * 1024 * 1024,
    }),
}) {
  if (!exact(runId, ID) || !exact(head, SHA) || (bootstrap && !exact(bootstrap, SHA)))
    throw new Error('Expected complete GitHub run and tool revision pins')
  const prior = await lastApproved(runId, get)

  if (prior && bootstrap && prior.sha !== bootstrap)
    throw new Error('The supplied SHA differs from the last approved Desktop tools')
  if (!prior && !bootstrap) throw new Error('The first publication needs an approved tools SHA')
  const sha = prior?.sha ?? bootstrap

  return {
    sha,
    run: prior?.run ?? 'bootstrap',
    source: prior?.source ?? FIRST_SOURCE,
    ...diffTools(sha, head, git),
  }
}

export function githubApprovalApi(env, send = fetch) {
  if (
    !env.GITHUB_TOKEN ||
    env.GITHUB_API_URL !== 'https://api.github.com' ||
    env.GITHUB_SERVER_URL !== 'https://github.com' ||
    !/^[\w.-]+\/[\w.-]+$/u.test(env.GITHUB_REPOSITORY)
  )
    throw new Error('GitHub approval history is not configured')
  const root = `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}`
  const repoUrl = `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}`

  return {
    runUrl: `${repoUrl}/actions/runs/`,
    repoUrl,
    async get(path) {
      const response = await send(root + path, {
        headers: {
          authorization: `Bearer ${env.GITHUB_TOKEN}`,
          accept: 'application/vnd.github+json',
        },
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      })

      if (!response.ok)
        throw new Error(`Could not verify GitHub approval history: HTTP ${response.status}`)

      return response.json()
    },
  }
}
