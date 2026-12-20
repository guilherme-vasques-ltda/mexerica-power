// What must be gone before a job erases its parent (MEP-204): Mexerica's own data, found while
// the team or the account row still exists, and the half-finished sign-ins to other services.
import { MEXERICA_TEAM_DATA } from '../registry'

import { sameId, stepsDomain } from './steps'

import type { TeamDataEntry } from '../registry'
import type { Domain, Kind, Target } from './types'

/**
 * Every Mexerica eraser of this kind, run clean once after the block step: the parent waits for
 * it, so no eraser finds its team or account already gone. The hourly Mexerica sweep keeps
 * running and writes the final Mexerica receipt once the parent is gone.
 */
export function mexericaData(kind: Kind, entries: TeamDataEntry[] = MEXERICA_TEAM_DATA): Domain {
  const erasers = [
    ...new Set(
      entries.flatMap((entry) => (kind === 'team' ? entry.eraseTeam : entry.eraseAccount) ?? []),
    ),
  ]

  return {
    name: `${kind}-mexerica-data`,
    kind,
    collections: [],
    discover: async () => ({ counts: {} }),
    effects: (target: Target) => [
      {
        key: `mexerica-data:${target.id}`,
        run: async () => {
          const errors: unknown[] = []

          for (const eraser of erasers)
            await eraser(target.id).catch((error: unknown) => errors.push(error))
          if (errors.length)
            throw new AggregateError(errors, `${String(errors.length)} erasers failed`)

          return true
        },
      },
    ],
    erase: async () => {},
    residue: async () => ({}),
  }
}

/** Pending OAuth states keyed by the team as an ObjectId and by the requester's id. */
const BY_TEAM_AND_REQUESTER = [
  'asana_oauth_pending',
  'canva_oauth_pending',
  'cloudflare_oauth_pending',
  'connector_oauth_ready',
  'figma_oauth_pending',
  'gitlab_oauth_pending',
  'jira_oauth_pending',
  'linear_oauth_pending',
  'plaud_oauth_pending',
  'posthog_oauth_pending',
  'sentry_oauth_pending',
  'slack_oauth_pending',
  'supabase_oauth_pending',
  'trello_oauth_pending',
  'vercel_oauth_pending',
] as const

/**
 * The team's sign-ins still waiting for their callback. Each row lives minutes under a TTL index;
 * deleting it ends the state as its expiry would, so a late callback finds nothing.
 */
export const teamOAuthPending = stepsDomain(
  'team-oauth-pending',
  'team',
  [...BY_TEAM_AND_REQUESTER, 'cloudflare_oauth_result', 'discord_pending_oauth'],
  (target) => [
    ...[...BY_TEAM_AND_REQUESTER, 'cloudflare_oauth_result'].map((collection) => ({
      collection,
      filter: { teamId: target.oid },
    })),
    { collection: 'discord_pending_oauth', filter: { teamId: sameId(target.id) } },
  ],
)

/** The sign-ins the person started and that still wait for their callback, in any team. */
export const accountOAuthPending = stepsDomain(
  'account-oauth-pending',
  'account',
  [...BY_TEAM_AND_REQUESTER, 'discord_pending_oauth'],
  (target) =>
    [...BY_TEAM_AND_REQUESTER, 'discord_pending_oauth'].map((collection) => ({
      collection,
      filter: { requesterUserId: target.id },
    })),
)
