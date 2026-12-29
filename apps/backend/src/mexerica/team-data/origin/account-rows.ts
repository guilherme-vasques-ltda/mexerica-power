// What else is plainly the person's: their routines, reminders and imports, their personal
// dashboards, their links to a chat service, and their name on the lists of who may use a team's
// connection. A team's connection stays with the team.
import { GridFSBucket, ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { deleteTrigger } from '@/lib/agent/trigger-service/delete'
import { db } from '@/lib/db'

import { collection, countSteps, idsOf, runSteps, sameId } from './steps'

import type { Step } from './steps'
import type { Domain, Target } from './types'
import type { ClientSession, Document } from 'mongodb'

const BINDINGS = 'team_byos_bindings'
const IMPORT_FILES = 'agent_bot_import_files'

/** Rows that carry the person's id and hold nothing of anyone else's. */
const BY_USER = [
  'agent_reminders',
  'agent_trigger_history',
  'auto_mode_authorizations',
  'memory_runtime_attributions',
  'memory_runtime_ingest_events',
  'memory_runtime_turns',
  'whatsapp_agents',
]
const MAPPINGS = [
  'discord_user_mappings',
  'lark_pair_codes',
  'lark_user_mappings',
  'slack_user_mappings',
]

async function steps({ id }: Target): Promise<Step[]> {
  const me = sameId(id)
  const personal = { visibility: 'personal', createdBy: me }
  const dashboards = await idsOf('cost_dashboards', personal)
  const inThem = { dashboardId: { $in: dashboards } }
  const panels = await idsOf('cost_panels', inThem)

  return [
    ...BY_USER.map((name) => ({ collection: name, filter: { userId: me } })),
    ...MAPPINGS.map((name) => ({ collection: name, filter: { nuphosUserId: me } })),
    { collection: 'plans', filter: { createdBy: me, teamId: null } },
    { collection: 'cost_panel_alerts', filter: { panelId: { $in: panels } } },
    { collection: 'cost_panel_snapshots', filter: inThem },
    { collection: 'cost_panels', filter: inThem },
    { collection: 'cost_dashboards', filter: personal },
    { collection: 'agent_bot_imports', filter: { userId: me } },
  ]
}

const named = ({ id }: Target) => ({
  $or: [{ 'access.memberAllowList': id }, { 'access.ownerUserId': id }],
})

/** The bindings of any team whose list names the person, by the array each is in. */
async function bindings({ id }: Target): Promise<{ teamId: ObjectId; field: string }[]> {
  const found: { teamId: ObjectId; field: string }[] = []

  for await (const doc of collection(BINDINGS).find())
    for (const [field, value] of Object.entries(doc))
      if (
        Array.isArray(value) &&
        (value as Document[]).some((each) =>
          (each.access as { memberAllowList?: string[] } | undefined)?.memberAllowList?.includes(
            id,
          ),
        )
      )
        found.push({ teamId: doc._id, field })

  return found
}

/**
 * An empty list lets nobody in, so taking the last name off one never opens it. A database only the
 * person used is left with no owner, which lets the team's administrators decide on it.
 */
async function leaveLists(target: Target, session: ClientSession) {
  for (const { teamId, field } of await bindings(target))
    await collection(BINDINGS).updateOne(
      { _id: teamId },
      { $pull: { [`${field}.$[].access.memberAllowList`]: target.id } as never },
      { session },
    )
  await collection('database_connections').updateMany(
    { 'access.ownerUserId': target.id },
    { $unset: { 'access.ownerUserId': '' } },
    { session },
  )
  await collection('database_connections').updateMany(
    named(target),
    { $pull: { 'access.memberAllowList': target.id } as never },
    { session },
  )
}

const files = () => new GridFSBucket(db(), { bucketName: IMPORT_FILES })

const triggerIds = async ({ id }: Target) =>
  (await idsOf('agent_triggers', { userId: sameId(id) })).map(String)

const importFiles = ({ id }: Target) =>
  idsOf('agent_bot_imports', { userId: sameId(id) }, 'fileId') as Promise<ObjectId[]>

async function left(target: Target) {
  return {
    ...(await countSteps(await steps(target))),
    agent_triggers: await collection('agent_triggers').countDocuments({
      userId: sameId(target.id),
    }),
    [BINDINGS]: (await bindings(target)).length,
    database_connections: await collection('database_connections').countDocuments(named(target)),
  }
}

export const accountRows: Domain = {
  name: 'account-rows',
  kind: 'account',
  collections: [
    ...BY_USER,
    ...MAPPINGS,
    'agent_triggers',
    'plans',
    'cost_panel_alerts',
    'cost_panel_snapshots',
    'cost_panels',
    'cost_dashboards',
    'agent_bot_imports',
    `${IMPORT_FILES}.files`,
    `${IMPORT_FILES}.chunks`,
    BINDINGS,
    'database_connections',
  ],
  discover: async (target) => ({
    counts: await left(target),
    refs: {
      triggers: (await triggerIds(target)).map((id) => ({ id })),
      files: (await importFiles(target)).map((id) => ({ id: id.toHexString() })),
    },
  }),
  effects: (target, manifest) => [
    {
      key: `triggers:${target.id}`,
      run: async () => {
        for (const { _id, userId } of await agentTriggers()
          .find({ userId: sameId(target.id) }, { projection: { _id: 1, userId: 1 } })
          .toArray())
          if (_id) await deleteTrigger(_id.toHexString(), userId)

        return true
      },
    },
    ...(manifest.refs?.files ?? []).map(({ id }) => ({
      key: `import:${id!}`,
      run: async () => {
        const _id = new ObjectId(id)

        if (await collection(`${IMPORT_FILES}.files`).countDocuments({ _id }))
          await files().delete(_id)
        // Chunks whose file record is already gone.
        await collection(`${IMPORT_FILES}.chunks`).deleteMany({ files_id: _id })

        return true
      },
    })),
  ],
  async erase(target, _manifest, session) {
    await runSteps(await steps(target), session)
    await leaveLists(target, session)
  },
  residue: left,
  // A routine that appeared since is removed by the product's own path, not by its row.
  stale: async (target, manifest) => {
    const known = new Set((manifest.refs?.triggers ?? []).map((ref) => ref.id))

    return (await triggerIds(target)).some((id) => !known.has(id))
  },
}
