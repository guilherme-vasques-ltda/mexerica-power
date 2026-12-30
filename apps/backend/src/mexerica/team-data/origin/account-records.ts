// What a deleted account leaves in records a team goes on using. The rows that are only the
// person's go. A record the team needs (what the AI cost, what ran on its databases, who decided
// a change) stays with no one's id, without the words the person wrote.
import { collection, countSteps, runSteps, sameId } from './steps'

import type { Step } from './steps'
import type { Domain, Target } from './types'
import type { Document } from 'mongodb'

/** An id no account can have, so what shows a person finds none. */
export const NO_ONE = '000000000000000000000000'

const TEAM = { teamId: { $type: ['string', 'objectId'] } } as const

/** Rows that are only the person's. */
const theirs = ({ id }: Target): Step[] => {
  const me = sameId(id)

  return [
    ...['agent_events', 'agent_task_reports', 'agent_team_memory_proposals', 'agent_todos'].map(
      (name) => ({ collection: name, filter: { userId: me } }),
    ),
    ...['discord_agent_threads', 'lark_agent_threads', 'slack_agent_threads'].map((name) => ({
      collection: name,
      filter: { agentUserId: me },
    })),
    { collection: 'discord_decisions', filter: { actorUserId: me } },
    { collection: 'agent_token_usage', filter: { userId: me, $nor: [TEAM] } },
  ]
}

type Change = {
  collection: string
  filter: Document
  set: Document
  unset?: Document
  arrayFilters?: Document[]
}

/** The changes that leave a team's record without the person, their words before their id. */
function changes({ id }: Target): Change[] {
  const me = sameId(id)
  const named = (name: string, field: string, path = field, more: Document = {}): Change => ({
    collection: name,
    filter: { [field]: me },
    set: { [path]: NO_ONE, ...more },
    ...(path.includes('$[me]') ? { arrayFilters: [{ [`me${path.split('$[me]')[1]!}`]: me }] } : {}),
  })
  const requests = 'database_change_requests'
  const plans = 'plans'
  const grants = 'permission_grant_proposals'

  return [
    {
      ...named('agent_token_usage', 'userId'),
      filter: { userId: me, ...TEAM },
      unset: { deviceId: '' },
    },
    named('agent_token_usage', 'actorUserId'),
    {
      ...named('database_query_audits', 'userId', 'userId', { sessionId: null }),
      unset: { queryStatement: '', queryInput: '' },
    },
    // Nobody is left to go on with a change they had open.
    {
      collection: requests,
      filter: { requesterUserId: me, status: { $in: ['draft', 'pending_approval', 'approved'] } },
      set: { status: 'canceled' },
    },
    named(requests, 'requesterUserId', 'requesterUserId', {
      title: '',
      description: '',
      risk: '',
      rollbackPlan: '',
    }),
    named(requests, 'authorizedExecutorUserIds', 'authorizedExecutorUserIds.$[me]'),
    named(requests, 'approvals.userId', 'approvals.$[me].userId', {
      'approvals.$[me].comment': null,
    }),
    named(requests, 'events.actorUserId', 'events.$[me].actorUserId', {
      'events.$[me].comment': null,
    }),
    named(requests, 'policySnapshot.updatedBy'),
    {
      collection: plans,
      filter: { createdBy: me, ...TEAM, status: { $in: ['proposed', 'approved'] } },
      set: { status: 'cancelled' },
    },
    { ...named(plans, 'createdBy'), filter: { createdBy: me, ...TEAM } },
    named(plans, 'approvedBy'),
    named(plans, 'rejectedBy'),
    named(plans, 'approvals.userId', 'approvals.$[me].userId'),
    named(
      plans,
      'actions.authorizedExecutorUserIds',
      'actions.$[].authorizedExecutorUserIds.$[me]',
    ),
    named(plans, 'actions.events.actorUserId', 'actions.$[].events.$[me].actorUserId', {
      'actions.$[].events.$[me].comment': null,
    }),
    {
      collection: grants,
      filter: { createdByUserId: me, status: 'proposed' },
      set: { status: 'rejected' },
    },
    named(grants, 'createdByUserId', 'createdByUserId', { reason: '' }),
    named(grants, 'decidedByUserId'),
  ]
}

async function left(target: Target) {
  const counts = await countSteps(theirs(target))

  for (const { collection: name, filter } of changes(target))
    counts[name] = (counts[name] ?? 0) + (await collection(name).countDocuments(filter))

  return counts
}

export const accountRecords: Domain = {
  name: 'account-records',
  kind: 'account',
  collections: [
    'agent_events',
    'agent_task_reports',
    'agent_team_memory_proposals',
    'agent_todos',
    'agent_token_usage',
    'database_change_requests',
    'database_query_audits',
    'discord_agent_threads',
    'discord_decisions',
    'lark_agent_threads',
    'permission_grant_proposals',
    'plans',
    'slack_agent_threads',
  ],
  discover: async (target) => ({ counts: await left(target) }),
  // Outside the job's transaction: years of usage and events do not fit in one.
  effects: (target) => [
    {
      key: `records:${target.id}`,
      run: async () => {
        for (const { collection: name, filter, set, unset, arrayFilters } of changes(target))
          await collection(name).updateMany(
            filter,
            { $set: set, ...(unset ? { $unset: unset } : {}) },
            arrayFilters ? { arrayFilters } : {},
          )
        for (const { collection: name, filter } of theirs(target))
          await collection(name).deleteMany(filter)

        return true
      },
    },
  ],
  erase: (target, _manifest, session) => runSteps(theirs(target), session),
  residue: left,
}
