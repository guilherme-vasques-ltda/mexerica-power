import { z } from 'zod'

import { verifiedMergedPull } from '@/lib/agent/github-pull-health'
import { BoundedTtlCache } from '@/lib/byos/gcp-monitoring-dashboards/cache'

import type { SessionResource } from '@/lib/agent/session-resources'

/** The longest a merged pull request stays proven to a list without asking GitHub again. */
export const PROOF_MS = 5 * 60_000
/** How long a list waits before it asks again a GitHub that was down or out of quota. */
export const RETRY_MS = 60_000
const MAX_PROOFS = 2_000

const checking = new Map<string, Promise<boolean>>()
const proven = new BoundedTtlCache<true>(PROOF_MS, MAX_PROOFS)
const unanswered = new BoundedTtlCache<true>(RETRY_MS, MAX_PROOFS)

/**
 * Whether GitHub says the pull request is merged with nothing left open on it; throws when GitHub
 * does not answer. `recent` accepts a proof up to `PROOF_MS` old: a list asks for every row on
 * each poll. The caller checks who may read the pull request, which is never remembered here.
 */
export async function mergeProof(
  installationId: number,
  pull: SessionResource & { repository: string; number: number },
  mergedAt: Date,
  recent: boolean,
) {
  // Starts as `forgetMergeProofs` looks it up.
  const key = JSON.stringify([
    installationId,
    pull.resourceId,
    pull.repository,
    pull.number,
    +mergedAt,
  ])

  if (recent && proven.get(key)) return true
  if (recent && unanswered.get(key)) throw new Error('GitHub did not answer a moment ago')
  const running = checking.get(key)

  if (running) return running
  const check = verifiedMergedPull(
    installationId,
    pull.repository,
    pull.number,
    pull.resourceId,
    mergedAt,
    AbortSignal.timeout(2_500),
  )

  checking.set(key, check)
  try {
    const merged = await check

    // An event that arrived meanwhile took the check off the map: its answer may predate the event.
    if (merged && checking.get(key) === check) proven.set(key, true)
    if (!merged) proven.forget((other) => other === key)

    return merged
  } catch (error) {
    unanswered.set(key, true)
    throw error
  } finally {
    if (checking.get(key) === check) checking.delete(key)
  }
}

const eventSchema = z.object({
  installation: z.object({ id: z.number() }),
  repository: z.object({ id: z.number() }),
  pull_request: z.object({ number: z.number() }).optional(),
  check_suite: z.object({ conclusion: z.string().nullish() }).optional(),
  state: z.string().optional(),
})

/** Drops the proofs a GitHub event may have made wrong, so the next list asks again. */
export function forgetMergeProofs(event: string, payload: unknown) {
  if (!['pull_request', 'pull_request_review', 'check_suite', 'status'].includes(event)) return
  const parsed = eventSchema.safeParse(payload)

  if (!parsed.success) return
  const { installation, repository, pull_request: pull, check_suite: suite, state } = parsed.data

  // A check that passed cannot undo a proof.
  if (!pull && ['success', 'neutral', 'skipped'].includes(suite?.conclusion ?? state ?? '')) return
  // GitHub names no merged pull request on a check, only its commit: the whole repository is asked again.
  const number = pull ? `${String(pull.number)}"` : ''
  const about = `[${String(installation.id)},"${String(repository.id)}/${number}`

  proven.forget((key) => key.startsWith(about))
  for (const key of checking.keys()) if (key.startsWith(about)) checking.delete(key)
}
