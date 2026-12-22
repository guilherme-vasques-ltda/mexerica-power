// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash, randomUUID } from 'node:crypto'

import { sealers } from '@/lib/byos/secrets'
import { db } from '@/lib/db'

import { conflict, day, missing, permit } from './contract'

import type { Connection, RecordPlan, Scope } from './contract'
import type { EncryptedSecret } from '@/lib/byos/secrets'

type PrivateRow = Scope & { _id: string; secret: EncryptedSecret }
type ConnectionRow = PrivateRow & {
  connection: Connection
  alias: string
  autoSent?: Record<string, number[]>
  autoRevision?: string
  refused?: boolean
}
type PlanRow = PrivateRow & {
  revision: string
  botId: string
  state: RecordPlan['state']
  createdAt: Date
  expiresAt: Date
  dueAt?: Date
  proposal?: string
  outstanding?: string
}
export const pluginConnections = () => db().collection<ConnectionRow>('mexerica_coding_connections')
export const pluginPlans = () => db().collection<PlanRow>('mexerica_coding_plans')
type ReadRow = Scope & {
  _id: string
  expiresAt: Date
  at?: Date
  planOffer?: { proposalId: string; targets: { id: string; project: string }[] }
  negotiations?: number
  planRuntime?: string
}
/** Turns that read conversations of a project: ids and a digest only, gone after a day. */
export const pluginReads = () => db().collection<ReadRow>('mexerica_coding_reads')
const turnDigest = ({ teamId, userId }: Scope, turnKey: string) =>
  createHash('sha256')
    .update(JSON.stringify([teamId, userId, turnKey]))
    .digest('hex')
const sessionDigest = ({ teamId, userId }: Scope, sessionId: string) =>
  createHash('sha256')
    .update(JSON.stringify([teamId, userId, 'session', sessionId]))
    .digest('hex')
const owner = ({ userId, teamId }: Scope) => ({ userId, teamId })
const audience = (scope: Scope, id: string) => ({ ...owner(scope), _id: id })
const byOwner = { teamId: 1, userId: 1 } as const
let ready: Promise<unknown> | undefined

function indexes() {
  ready ??= Promise.all([
    pluginConnections().createIndex(
      { ...byOwner, 'connection.target.provider': 1, alias: 1 },
      { unique: true },
    ),
    pluginPlans().createIndex({ ...byOwner, createdAt: -1 }),
    pluginPlans().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    pluginPlans().createIndex({ dueAt: 1 }, { sparse: true }),
    pluginPlans().createIndex({ proposal: 1 }, { unique: true, sparse: true }),
    pluginPlans().createIndex({ outstanding: 1 }, { unique: true, sparse: true }),
    pluginReads().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]).catch((err: unknown) => {
    ready = undefined
    throw err
  })

  return ready
}

// Bind each encrypted value to its owner, purpose and record, including after a key rotation.
function envelope(scope: Scope, id: string, kind: string, value: unknown) {
  return sealers.linear.seal(JSON.stringify({ ...owner(scope), id, kind, value }))
}
function read<T>(row: PrivateRow, kind: string): T {
  const data = JSON.parse(sealers.linear.open(row.secret))

  if (
    data.kind !== kind ||
    data.id !== row._id ||
    data.userId !== row.userId ||
    data.teamId !== row.teamId
  )
    throw missing()

  return data.value
}
function encode(scope: Scope, plan: RecordPlan, next?: number): PlanRow {
  const createdAt = new Date(plan.createdAt)
  const open = plan.state === 'draft' || plan.state === 'active'
  const source = plan.source

  return {
    ...audience(scope, plan.id),
    revision: plan.revision,
    botId: plan.botId,
    state: plan.state,
    createdAt,
    secret: envelope(scope, plan.id, 'plan', plan),
    expiresAt: new Date(createdAt.getTime() + (plan.state === 'draft' ? day : 7 * day)),
    ...(next === undefined ? {} : { dueAt: new Date(next) }),
    ...(plan.turnKey
      ? {
          proposal: createHash('sha256')
            .update(JSON.stringify([scope.teamId, scope.userId, plan.botId, plan.turnKey]))
            .digest('hex'),
        }
      : {}),
    ...(open && source ? { outstanding: `${source.planId}:${source.index}` } : {}),
  }
}

export const mongoStore = {
  async connect(scope: Scope, connection: Connection, token: string) {
    await indexes()
    const secret = envelope(scope, connection.id, 'credential', token)

    try {
      await pluginConnections().insertOne({
        ...audience(scope, connection.id),
        connection,
        secret,
        alias: connection.name.normalize().toLowerCase(),
      })
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw conflict()
      throw error
    }
  },
  async connections(scope: Scope) {
    const rows = await pluginConnections()
      .find(owner(scope), { projection: { secret: 0 } })
      .toArray()

    return rows.map((row) => row.connection)
  },
  async credentials(scope: Scope, id: string) {
    const row = await pluginConnections().findOne(audience(scope, id))

    if (!row) throw missing()

    return { connection: row.connection, token: read<string>(row, 'credential') }
  },
  async access(scope: Scope, id: string, grants: Connection['grants']) {
    const row = await pluginConnections().findOne(audience(scope, id), {
      projection: { secret: 0 },
    })

    if (!row) throw missing()
    const previous = row.connection
    const permits = Object.fromEntries(
      Object.keys(grants).map((bot) => [
        bot,
        grants[bot] === previous.grants[bot] ? permit(previous, bot) : randomUUID(),
      ]),
    )
    const result = await pluginConnections().updateOne(
      {
        ...audience(scope, id),
        'connection.version': previous.version,
        autoRevision: row.autoRevision ?? { $exists: false },
      },
      {
        $set: {
          'connection.grants': grants,
          'connection.permits': permits,
          'connection.auto': Object.fromEntries(
            Object.entries(previous.auto ?? {}).filter(([bot]) => grants[bot] === 'approve'),
          ),
          'connection.version': randomUUID(),
        },
      },
    )

    if (!result.matchedCount) throw conflict()
  },
  async overview(scope: Scope, id: string, bots: string[]) {
    const result = await pluginConnections().updateOne(audience(scope, id), {
      $set: { 'connection.overview': [...new Set(bots)] },
    })

    if (!result.matchedCount) throw missing()
  },
  async linkProject(scope: Scope, id: string, projectId: string | null) {
    const result = await pluginConnections().updateOne(
      audience(scope, id),
      projectId
        ? { $set: { 'connection.mexericaProjectId': projectId } }
        : { $unset: { 'connection.mexericaProjectId': '' } },
    )

    if (!result.matchedCount) throw missing()
  },
  /** The turn, and the conversations it ran in until the owner writes again. */
  async markRead(scope: Scope, turnKey: string, sessions: string[] = []) {
    await indexes()
    const at = new Date()
    const marks = [turnDigest(scope, turnKey), ...sessions.map((id) => sessionDigest(scope, id))]

    await Promise.all(
      marks.map((_id) =>
        pluginReads().updateOne(
          { _id },
          { $set: { ...owner(scope), at, expiresAt: new Date(at.getTime() + 7 * day) } },
          { upsert: true },
        ),
      ),
    )
  },
  /** When the conversation last read plugin data, if it did within the week. */
  async sessionReadAt(scope: Scope, sessionId: string) {
    const row = await pluginReads().findOne(
      { _id: sessionDigest(scope, sessionId), ...owner(scope) },
      { projection: { at: 1 } },
    )

    return row?.at
  },
  async readInTurn(scope: Scope, turnKey: string) {
    return Boolean(
      await pluginReads().findOne(
        { _id: turnDigest(scope, turnKey), ...owner(scope) },
        { projection: { _id: 1 } },
      ),
    )
  },
  async reauthorize(scope: Scope, connection: Connection, token: string) {
    const secret = envelope(scope, connection.id, 'credential', token)
    const result = await pluginConnections().updateOne(
      { ...audience(scope, connection.id), 'connection.version': connection.version },
      {
        $set: { secret, 'connection.version': randomUUID() },
        $unset: { 'connection.permits': '', refused: '' },
      },
    )

    if (!result.matchedCount) throw conflict()
  },
  async disconnect(scope: Scope, id: string) {
    if (!(await pluginConnections().deleteOne(audience(scope, id))).deletedCount) throw missing()
  },
  async create(scope: Scope, plan: RecordPlan) {
    await indexes()
    try {
      await pluginPlans().insertOne(encode(scope, plan))
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw conflict()
      throw error
    }
  },
  async plans(scope: Scope, botId?: string, limit = 40) {
    const rows = await pluginPlans()
      .find({ ...owner(scope), ...(botId ? { botId } : {}), expiresAt: { $gt: new Date() } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray()

    return rows.map((row) => read<RecordPlan>(row, 'plan'))
  },
  async find(scope: Scope, id: string) {
    const row = await pluginPlans().findOne({
      ...audience(scope, id),
      expiresAt: { $gt: new Date() },
    })

    if (!row) throw missing()

    return read<RecordPlan>(row, 'plan')
  },
  // All transitions, including reserving work before network I/O, compete for one revision.
  async save(scope: Scope, plan: RecordPlan, next?: number) {
    const newer = { ...plan, revision: randomUUID() }
    const result = await pluginPlans().replaceOne(
      { ...audience(scope, plan.id), revision: plan.revision, expiresAt: { $gt: new Date() } },
      encode(scope, newer, next),
    )

    if (!result.matchedCount) throw conflict()

    return newer
  },
  async due(now: number) {
    await indexes()
    const rows = await pluginPlans()
      .find(
        { dueAt: { $lte: new Date(now) }, expiresAt: { $gt: new Date(now) } },
        { projection: { _id: 1, userId: 1, teamId: 1 } },
      )
      .sort({ dueAt: 1 })
      .limit(12)
      .toArray()

    return rows.map((row) => ({ ...owner(row), id: row._id }))
  },
}
export type Store = typeof mongoStore
