// What a deleted account leaves in records a team goes on using. The rows that are only the
// person's go. A record the team needs (what the AI cost, what ran on its databases, who decided
// a change) stays with no one's id, without the words the person wrote.
import { teamPrefix } from '../sign-in-erasure'

import { collection, countSteps, idsOf, runSteps, sameId } from './steps'

import type { Step } from './steps'
import type { Domain, Target } from './types'
import type { Document } from 'mongodb'

/** An id no account can have, so what shows a person finds none. */
export const NO_ONE = '000000000000000000000000'

const TEAM = { teamId: { $type: ['string', 'objectId'] } } as const

/** Rows of a conversation, by the field that names it. Its owner is on them, whoever asked. */
const IN_CHAT = { agent_task_reports: 'sessionId', agent_todos: 'taskId' }

/** Rows that are only the person's. What belongs to a conversation goes or stays with it. */
const theirs = async ({ id }: Target): Promise<Step[]> => {
  const me = sameId(id)
  const chats = await idsOf('agent_conversations', { userId: me }, 'sessionId')

  return [
    ...['agent_events', 'agent_team_memory_proposals'].map((name) => ({
      collection: name,
      filter: { userId: me },
    })),
    ...Object.entries(IN_CHAT).map(([name, chat]) => ({
      collection: name,
      filter: { userId: me, [chat]: { $nin: chats } },
    })),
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
  set?: Document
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
    ...Object.keys(IN_CHAT).map((name) => named(name, 'userId')),
    // Whoever ran it, a computer of the person's names them.
    {
      collection: 'agent_token_usage',
      filter: { runtimeId: teamPrefix(`local_${id}_`) },
      unset: { runtimeId: '', deviceId: '' },
    },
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

async function unchanged(target: Target) {
  const counts: Record<string, number> = {}

  for (const { collection: name, filter } of changes(target))
    counts[name] = (counts[name] ?? 0) + (await collection(name).countDocuments(filter))

  return counts
}

async function left(target: Target) {
  const counts = await unchanged(target)

  for (const [name, count] of Object.entries(await countSteps(await theirs(target))))
    counts[name] = (counts[name] ?? 0) + count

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
        for (const { collection: name, filter } of await theirs(target))
          await collection(name).deleteMany(filter)
        for (const { collection: name, filter, set, unset, arrayFilters } of changes(target))
          await collection(name).updateMany(
            filter,
            { ...(set ? { $set: set } : {}), ...(unset ? { $unset: unset } : {}) },
            arrayFilters ? { arrayFilters } : {},
          )

        return true
      },
    },
  ],
  erase: async (target, _manifest, session) => runSteps(await theirs(target), session),
  residue: left,
  // While the job waited, other people went on in a conversation the person had made.
  stale: async (target) => Object.values(await unchanged(target)).some(Boolean),
}
