// Reads a pull request's checks straight from GitHub, with a connection the
// conversation may already use. Nothing a Bot says enters this reading.
import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { getInstallationToken } from '@/lib/byos/github'
import { GITHUB_API, githubFetch } from '@/lib/byos/github-http'
import { githubScopeOf, inGithubScope } from '@/mexerica/projects/github-scope'
import { teamByosBindings } from '@/models'

import { pullOf, UNTIL_LIMITS } from './types'

import type { BergaUntil, CheckReading } from './types'
import type { AgentConversation } from '@/lib/agent/db'

type CheckRun = {
  id: number
  name: string
  status: string
  conclusion: string | null
}
type CommitStatus = { id: number; context: string; state: string }
type Pull = { head: { sha: string }; mergeable_state?: string | null }

const PAGES = 10
const TIMEOUT_MS = 10_000
const NEUTRAL = new Set(['neutral', 'skipped'])

async function getJson<T>(token: string, path: string): Promise<T> {
  const response = await githubFetch(`${GITHUB_API}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })

  if (!response.ok) throw new Error(`GitHub answered ${String(response.status)}`)

  return (await response.json()) as T
}

/** Every entry of a counted list; an incomplete list is an error, never a shorter answer. */
async function getAll<T>(
  token: string,
  path: string,
  entries: (body: Record<string, unknown>) => T[],
) {
  const all: T[] = []

  for (let page = 1; page <= PAGES; page++) {
    const body = await getJson<{ total_count: number }>(
      token,
      `${path}per_page=100&page=${String(page)}`,
    )
    const batch = entries(body)

    all.push(...batch)
    if (all.length >= body.total_count) return all
    if (!batch.length) break
  }
  throw new Error('GitHub returned an incomplete list of checks')
}

/** A run cancelled because a newer one of the same name replaced it says nothing. */
const counted = (runs: CheckRun[]) =>
  runs.filter(
    (run) =>
      run.conclusion !== 'cancelled' ||
      !runs.some((other) => other.name === run.name && other.id > run.id),
  )

const byText = (a: string, b: string) => a.localeCompare(b)

export function readingOf(pull: Pull, runs: CheckRun[], statuses: CommitStatus[]): CheckReading {
  const { sha } = pull.head
  const live = counted(runs)
  const id = createHash('sha256')
    .update(
      JSON.stringify([
        sha,
        ...live
          .map((run) => `r${String(run.id)}:${run.status}:${String(run.conclusion)}`)
          .sort(byText),
        ...statuses.map((status) => `s${String(status.id)}:${status.state}`).sort(byText),
      ]),
    )
    .digest('hex')
  const reading = (state: CheckReading['state'], failed: string[] = []) => ({
    id,
    state,
    sha,
    failed: [...new Set(failed)]
      .slice(0, UNTIL_LIMITS.failedNames)
      .map((name) => name.slice(0, 120)),
  })

  // GitHub runs no pull request workflow while the branch conflicts with its base.
  if (!live.length && !statuses.length)
    return pull.mergeable_state === 'dirty'
      ? reading('failed', ['merge conflict'])
      : reading('pending')
  if (
    live.some((run) => run.status !== 'completed') ||
    statuses.some((status) => status.state === 'pending')
  )
    return reading('pending')
  const failed = [
    ...live
      .filter((run) => run.conclusion !== 'success' && !NEUTRAL.has(run.conclusion ?? ''))
      .map((run) => run.name),
    ...statuses.filter((status) => status.state !== 'success').map((status) => status.context),
  ]

  if (failed.length) return reading('failed', failed)

  return live.some((run) => run.conclusion === 'success') || statuses.length
    ? reading('passed')
    : reading('pending')
}

export async function readChecks(installationId: number, until: BergaUntil): Promise<CheckReading> {
  const { repository, number } = pullOf(until)
  const { token } = await getInstallationToken(installationId)
  const pull = await getJson<Pull>(token, `/repos/${repository}/pulls/${String(number)}`)
  const commit = `/repos/${repository}/commits/${pull.head.sha}`
  const [runs, statuses] = await Promise.all([
    getAll(token, `${commit}/check-runs?filter=latest&`, (body) => body.check_runs as CheckRun[]),
    getAll(token, `${commit}/status?`, (body) => body.statuses as CommitStatus[]),
  ])

  return readingOf(pull, runs, statuses)
}

/** Whether this conversation may use the installation now; asked again at every reading. */
export async function mayRead(
  conversation: AgentConversation,
  installationId: number,
  until: BergaUntil,
) {
  if (!inGithubScope(await githubScopeOf(conversation.sessionId), pullOf(until).repository))
    return false
  // Lazy: the credential options reach the route graph.
  const { resourceCredentialAllowed } = await import('@/lib/agent/session-resource-lookup')

  return resourceCredentialAllowed(conversation, {
    provider: 'github',
    integrationId: String(installationId),
  })
}

/** The GitHub connection of this Bot that reaches the pull request, or null. */
export async function findConnection(
  bot: AgentConversation,
  until: BergaUntil,
): Promise<number | null> {
  if (!bot.teamId) return null
  const team = await teamByosBindings().findOne(
    { _id: new ObjectId(bot.teamId) },
    { projection: { githubInstallations: 1 } },
  )

  for (const { installationId: id } of team?.githubInstallations ?? []) {
    if (!(await mayRead(bot, id, until))) continue
    try {
      await readChecks(id, until)

      return id
    } catch {
      // This installation does not cover the repository; another may.
    }
  }

  return null
}
