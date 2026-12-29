import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

import paths from './desktop-feed-approval-paths.json' with { type: 'json' }

export const PUBLICATION_ENV = 'desktop-feed-release'
const WORKFLOW_PATH = '.github/workflows/mexerica-envio-desktop.yml'
const PUBLICATION_JOB = 'Sign and publish the approved Desktop update'
const ROLLBACK_PATH = '.github/workflows/mexerica-voltar-feed-desktop.yml'
const ROLLBACK_JOB = 'Restore the approved Desktop rollback'
const SHA = /^[a-f0-9]{40}$/u
const ID = /^[1-9]\d{0,19}$/u
const PAGE_SIZE = 50
const exact = (value, pattern) => typeof value === 'string' && pattern.exec(value)?.[0] === value

export function desktopReceiptAttempt(command, currentAttempt, originalAttempt) {
  if (!exact(currentAttempt, ID)) throw new Error('Desktop run attempt is missing')
  const attempt = command === 'receipt' ? currentAttempt : originalAttempt

  if (attempt !== '1')
    throw new Error('Desktop publication and its retries require the first complete receipt')

  return attempt
}

async function lastApproved(runId, get, runUrl) {
  for (let page = 1; ; page++) {
    const entries = await get(
      `/deployments?environment=${PUBLICATION_ENV}&task=deploy&per_page=${PAGE_SIZE}&page=${page}`,
    )

    for (const deployment of entries) {
      if (
        deployment.environment !== PUBLICATION_ENV ||
        // GitHub names no app when another app dispatched the run; its job and approval are checked below.
        (deployment.performed_via_github_app ?? { slug: 'github-actions' }).slug !==
          'github-actions' ||
        !Number.isSafeInteger(deployment.id)
      )
        continue
      const statuses = await get(`/deployments/${deployment.id}/statuses?per_page=100`)
      const active = statuses.find((status) => ['in_progress', 'success'].includes(status.state))

      if (!active) continue
      const match = /^([1-9]\d*)\/job\/([1-9]\d*)$/u.exec(
        typeof active.log_url === 'string' && active.log_url.startsWith(runUrl)
          ? active.log_url.slice(runUrl.length)
          : '',
      )

      if (!match) throw new Error('Cannot identify an approved Desktop job')
      const [, previousRun, jobId] = match

      if (previousRun === runId) continue
      const job = await get(`/actions/jobs/${jobId}`)
      const run = await get(`/actions/runs/${previousRun}`)
      const rollback = run.path === ROLLBACK_PATH && job.name === ROLLBACK_JOB

      if (!rollback && (run.path !== WORKFLOW_PATH || job.name !== PUBLICATION_JOB))
        throw new Error('Another workflow used the protected Desktop release environment')
      if (
        run.event !== 'workflow_dispatch' ||
        run.head_branch !== 'main' ||
        !Number.isSafeInteger(job.run_attempt) ||
        job.run_attempt < 1 ||
        String(job.run_id) !== previousRun ||
        job.head_sha !== run.head_sha ||
        deployment.sha !== run.head_sha ||
        !exact(run.head_sha, SHA)
      )
        throw new Error('Previous Desktop approval has unexpected provenance')
      const reviews = await get(`/actions/runs/${previousRun}/approvals`)

      if (
        !reviews.some(
          ({ state, environments }) =>
            state === 'approved' && environments.some(({ name }) => name === PUBLICATION_ENV),
        )
      )
        throw new Error('The previous Desktop run has no recorded approval')
      if (rollback) continue

      return { sha: run.head_sha, run: previousRun }
    }
    if (entries.length < PAGE_SIZE) return null
  }
}

function diffTools(base, head, git) {
  if (!git(['rev-list', '--first-parent', head]).toString('utf8').split('\n').includes(base))
    throw new Error('Approved Desktop tools are not in the first-parent history')
  const diff = ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-color']
  const range = [base, head, '--', ...paths]
  const patch = git([...diff, '--binary', ...range])
  const files = git([...diff, '--name-only', '-z', ...range])
    .toString('utf8')
    .split('\0')
    .filter(Boolean)

  if (files.some((file) => !/^[A-Za-z0-9/_.-]{1,300}$/u.test(file)))
    throw new Error('Cannot represent the changed Desktop release paths in the receipt')

  return { files, digest: createHash('sha256').update(patch).digest('hex') }
}

export async function desktopToolsApproval({
  runId,
  head,
  bootstrap,
  runUrl,
  get,
  git = (args) =>
    execFileSync('git', args, {
      cwd: new URL('../../../../', import.meta.url),
      maxBuffer: 16 * 1024 * 1024,
    }),
}) {
  if (!exact(runId, ID) || !exact(head, SHA) || (bootstrap && !exact(bootstrap, SHA)))
    throw new Error('Expected complete GitHub run and tool revision pins')
  const prior = await lastApproved(runId, get, runUrl)

  if (prior && bootstrap && prior.sha !== bootstrap)
    throw new Error('The supplied SHA differs from the last approved Desktop tools')
  if (!prior && !bootstrap) throw new Error('The first publication needs an approved tools SHA')
  const sha = prior?.sha ?? bootstrap

  return { sha, run: prior?.run ?? 'bootstrap', ...diffTools(sha, head, git) }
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
