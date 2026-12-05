// The team domains whose rows hang only off the team, by exact filters (MEP-183). ObjectId fields
// are compared as ObjectIds; string fields take the team's id in any letter case.
import { cliTokens, revokeCliToken } from '@/lib/identity/cli-tokens'

import { sameId, stepsDomain } from './steps'

import type { Target } from './types'

const byOid = (collection: string) => (target: Target) => ({
  collection,
  filter: { teamId: target.oid },
})
const byString = (collection: string) => (target: Target) => ({
  collection,
  filter: { teamId: sameId(target.id) },
})

const IDENTITY = [
  byOid('team_invitations'),
  byOid('user_team_sidebar_favorites'),
  byOid('team_home_layouts'),
  (target: Target) => ({
    collection: 'device_logins',
    filter: { 'approval.teamId': sameId(target.id) },
  }),
  byString('cli_tokens'),
]

/** Invitations, layouts and sign-ins that name the team; its Bot tokens are revoked first. */
export const teamIdentity = stepsDomain(
  'team-identity',
  'team',
  [
    'team_invitations',
    'user_team_sidebar_favorites',
    'team_home_layouts',
    'device_logins',
    'cli_tokens',
  ],
  (target) => IDENTITY.map((step) => step(target)),
  {
    block: async (target) => {
      const tokens = await cliTokens()
        .find({ teamId: sameId(target.id) }, { projection: { _id: 1, userId: 1 } })
        .toArray()

      // Revoking also removes the token's avatar.
      for (const token of tokens) await revokeCliToken(token.userId, token._id.toHexString())
    },
  },
)

/** Each collection and how its \`teamId\` is stored. */
const CONTENT: [string, 'oid' | 'string'][] = [
  ['boards', 'string'],
  ['board_folders', 'string'],
  ['architecture_diagrams', 'oid'],
  ['designs', 'oid'],
  ['team_mcp_servers', 'string'],
  ['agent_instructions', 'oid'],
  ['agent_memories', 'string'],
  ['agent_team_memories', 'string'],
  ['agent_team_memory_proposals', 'string'],
  ['memory_runtime_scores', 'string'],
  ['agent_todos', 'string'],
  ['agent_task_reports', 'string'],
  ['runtime_auth_refusals', 'string'],
  ['runtime_image_change_events', 'string'],
]

/** What the team made and kept: boards before their folders. */
export const teamContent = stepsDomain(
  'team-content',
  'team',
  CONTENT.map(([name]) => name),
  (target) =>
    CONTENT.map(([name, type]) => (type === 'oid' ? byOid(name) : byString(name))(target)),
)

/** A phone's pending Live Activity rows for the team, and the team's Live Activity sessions. */
export const teamPush = stepsDomain(
  'team-push',
  'team',
  ['push_devices', 'push_live_activity_sessions'],
  (target) => [
    {
      collection: 'push_devices',
      filter: { 'liveActivityPending.teamId': sameId(target.id) },
      pull: { liveActivityPending: { teamId: sameId(target.id) } },
    },
    { collection: 'push_live_activity_sessions', filter: { teamId: sameId(target.id) } },
  ],
)
