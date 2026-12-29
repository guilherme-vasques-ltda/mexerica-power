// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useTriggerScheduler } from '@/lib/test/doubles/trigger-scheduler'

import type { AuthVariables, TeamAuthVariables } from '@/middleware/auth'

const OWNER = new ObjectId().toHexString()
const VIEWER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const triggerId = new ObjectId()
const OLD_EXPIRY = new Date(Date.now() + 60 * 60 * 1000)
const NEW_EXPIRY = new Date(Date.now() + 3 * 60 * 60 * 1000)

let row: Record<string, unknown>
let requestUser = OWNER
let bot = false
let targetKind: 'channel' | undefined
let rejectSchedule = false

// One in-memory Trigger, so a PATCH and the GET after it see the same row.
function collection(name: string) {
  return {
    findOne: () =>
      Promise.resolve(
        name === 'agent_triggers'
          ? { ...row }
          : name === 'agent_conversations'
            ? {
                userId: OWNER,
                teamId: TEAM,
                sessionId: 'bound-session',
                public: true,
                kind: targetKind,
              }
            : null,
      ),
    countDocuments: () => Promise.resolve(0),
    updateOne: (_filter: unknown, update: Record<string, Record<string, unknown>>) => {
      if (name === 'agent_triggers') {
        for (const field of Object.keys(update.$unset ?? {})) delete row[field]
        for (const [field, amount] of Object.entries(update.$inc ?? {})) {
          row[field] = Number(row[field] ?? 0) + Number(amount)
        }
        Object.assign(row, update.$set)
      }

      return Promise.resolve({ matchedCount: 1, modifiedCount: 1 })
    },
    insertOne: () => Promise.resolve({ insertedId: null }),
    updateMany: () => Promise.resolve({ matchedCount: 0, modifiedCount: 0 }),
    deleteMany: () => Promise.resolve({ deletedCount: 0 }),
    find: () => ({ toArray: () => Promise.resolve([]) }),
  }
}

useDb({
  db: () => ({ collection }) as never,
  withTransaction: (body: (session: never) => Promise<void>) => body({} as never),
})
useIdentity({ getTeamMembership: async () => ({ role: 'MEMBER' }) })
useTriggerScheduler({
  scheduleCronTrigger: async (_id, cron) => {
    if (rejectSchedule && cron === '0 10 * * *') {
      row.lastRunAt = NEW_EXPIRY
      throw new Error('Scheduler unavailable')
    }
  },
  unscheduleCronTrigger: async () => {},
})

const { registerTriggerItemRoutes } = await import('./items')

const app = new Hono<{ Variables: AuthVariables & Partial<Pick<TeamAuthVariables, 'teamId'>> }>()

app.use(async (c, next) => {
  c.set('userId', requestUser)
  if (bot) c.set('agentRun', true)
  if (row.teamId === TEAM) c.set('teamId', TEAM)
  await next()
})
app.onError((err, c) =>
  err instanceof AppError
    ? c.json({ error: err.message, code: err.code }, err.status)
    : c.json({ error: err.message }, 500),
)
const routes = new Hono<{ Variables: AuthVariables }>()

registerTriggerItemRoutes(routes)
app.route('/', routes)

const patch = (body: Record<string, unknown>) =>
  app.request(`/${triggerId.toHexString()}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
const readBack = async () =>
  (await (await app.request(`/${triggerId.toHexString()}`)).json()) as Record<string, unknown>

beforeEach(() => {
  requestUser = OWNER
  bot = false
  targetKind = undefined
  rejectSchedule = false
  row = {
    _id: triggerId,
    userId: OWNER,
    name: 'Release check',
    messageTemplate: 'Check the release',
    triggerType: 'cron',
    cronExpression: '0 9 * * *',
    timeZone: 'UTC',
    targetSessionId: 'bound-session',
    enabled: false,
    configRevision: 1,
    expiresAt: OLD_EXPIRY,
    createdAt: new Date(),
    updatedAt: new Date(),
  }
})

test('PATCH edits in place; a legacy PATCH cannot overwrite the limit or the execution history', async () => {
  const at = new Date('2026-01-01T01:00:00.000Z')
  const history = {
    targetSessionId: 'bound-session',
    createdAt: row.createdAt,
    lastRunAt: at,
    lastFiredAt: at,
    runAnomalies: [{ id: 'historical', at, kind: 'scheduled' }],
    lastWebhookDelivery: { at, status: 'fired' },
  }

  Object.assign(row, history)
  const storedHistory = JSON.parse(JSON.stringify(history))
  const completeEdit = {
    name: 'Morning check',
    messageTemplate: 'Summarize the daily releases.',
    cronExpression: '30 8 * * 1-5',
    timeZone: 'America/Sao_Paulo',
    expiresAt: NEW_EXPIRY.toISOString(),
    timeoutSeconds: 300,
  }

  expect(await readBack()).toMatchObject({ timeoutSeconds: null })
  expect((await patch(completeEdit)).status).toBe(200)
  expect(await readBack()).toMatchObject({
    id: triggerId.toHexString(),
    ...storedHistory,
    ...completeEdit,
    configRevision: 2,
  })
  expect((await patch(completeEdit)).status).toBe(200)
  expect(row.configRevision).toBe(2)
  expect((await patch({ name: 'Renamed by an older app' })).status).toBe(200)
  expect(await readBack()).toMatchObject({
    ...storedHistory,
    timeoutSeconds: 300,
    configRevision: 3,
  })
  expect((await patch({ timeoutSeconds: null })).status).toBe(200)
  expect(row).not.toHaveProperty('timeoutSeconds')
  expect(await readBack()).toMatchObject({
    ...storedHistory,
    timeoutSeconds: null,
    configRevision: 4,
  })
})

test('POST and PATCH reject invalid timeout values, and POST does not accept null', async () => {
  for (const timeoutSeconds of [0, -1, 29, 1801, 120.5, '300', true, {}]) {
    const body = {
      name: 'Check',
      targetSessionId: 'bound-session',
      messageTemplate: 'Check',
      timeoutSeconds,
    }
    const post = await app.request('/', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const edited = await patch({ timeoutSeconds })

    expect(post.status).toBe(400)
    expect(await post.json()).toMatchObject({ code: 'invalid_request' })
    expect(edited.status).toBe(400)
    expect(await edited.json()).toMatchObject({ code: 'invalid_request' })
  }
  expect(
    (
      await app.request('/', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Check',
          targetSessionId: 'bound-session',
          messageTemplate: 'Check',
          timeoutSeconds: null,
        }),
      })
    ).status,
  ).toBe(400)
  for (const timeoutSeconds of [30, 1800]) {
    expect((await patch({ timeoutSeconds })).status).toBe(200)
    expect((await readBack()).timeoutSeconds).toBe(timeoutSeconds)
  }
})

test('only the owner, not a Bot or another reader, can change an armed automation', async () => {
  Object.assign(row, { teamId: TEAM, lifecycle: 'armed' })
  bot = true
  const agentEdit = await patch({ timeoutSeconds: 30 })

  expect(agentEdit.status).toBe(403)
  expect(await agentEdit.json()).toMatchObject({ code: 'trigger_armed_read_only' })
  bot = false
  requestUser = VIEWER
  const viewerEdit = await patch({ timeoutSeconds: 30 })

  expect(viewerEdit.status).toBe(403)
  expect(await viewerEdit.json()).toMatchObject({ code: 'trigger_access_denied' })
  expect(row).not.toHaveProperty('timeoutSeconds')
  requestUser = OWNER
  expect((await patch({ timeoutSeconds: 30 })).status).toBe(200)
})

test('channel posts cannot advertise or store a time limit for a Bot turn', async () => {
  targetKind = 'channel'
  expect(await readBack()).toMatchObject({ timeoutEditable: false })
  expect((await patch({ timeoutSeconds: 120 })).status).toBe(400)
  expect((await patch({ name: 'New title' })).status).toBe(200)
})

test('scheduler rollback restores the old config but not an old snapshot of run history', async () => {
  Object.assign(row, { enabled: true, timeoutSeconds: 120, lastRunAt: OLD_EXPIRY })
  rejectSchedule = true
  expect((await patch({ cronExpression: '0 10 * * *', timeoutSeconds: 300 })).status).toBe(500)
  expect(await readBack()).toMatchObject({
    cronExpression: '0 9 * * *',
    timeoutSeconds: 120,
    configRevision: 1,
    lastRunAt: NEW_EXPIRY.toISOString(),
  })
})

describe('PATCH persists expiresAt', () => {
  test('a new expiry and cron in one request are both read back', async () => {
    const res = await patch({ expiresAt: NEW_EXPIRY.toISOString(), cronExpression: '0 10 * * *' })

    expect(res.status).toBe(200)
    expect(await readBack()).toMatchObject({
      cronExpression: '0 10 * * *',
      expiresAt: NEW_EXPIRY.toISOString(),
    })
  })

  test('null removes the expiry', async () => {
    expect((await patch({ expiresAt: null })).status).toBe(200)
    expect(await readBack()).not.toHaveProperty('expiresAt')
  })

  test('an invalid or past expiry is rejected and leaves the stored one', async () => {
    for (const expiresAt of ['not a date', 1_900_000_000_000, '2020-01-01T00:00:00.000Z']) {
      expect([expiresAt, (await patch({ expiresAt })).status]).toEqual([expiresAt, 400])
    }
    expect(await readBack()).toMatchObject({ expiresAt: OLD_EXPIRY.toISOString() })
  })
})

test('a Trigger read or changed names itself, so a post can show it live (#6602)', async () => {
  const named = {
    ref: { kind: 'trigger', id: triggerId.toHexString() },
    uri: `mexerica://trigger/${triggerId.toHexString()}`,
  }

  expect(await (await patch({ name: 'Release gate' })).json()).toMatchObject(named)
  expect(await readBack()).toMatchObject(named)
})

describe('PATCH persists precheck', () => {
  test('opts in to two readings of a public JSON field and can return to immediate checking', async () => {
    const url = 'https://status.example.com/health.json'
    const confirmJsonField = 'due'

    expect(
      (await patch({ precheck: { kind: 'http', url, confirmJsonField: 'report.due' } })).status,
    ).toBe(400)
    const saved = await patch({ precheck: { kind: 'http', url, confirmJsonField } })

    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ precheck: { kind: 'http', url, confirmJsonField } })
    row.precheckState = {
      lastHash: 'internal',
      lastCheckedAt: new Date(),
      lastStatus: 'pending',
      confirmation: { revision: 0, slot: 0, sourceMillis: 0, candidate: 'internal-candidate' },
    }
    const reading = await readBack()

    expect(reading.precheckState).toMatchObject({ lastStatus: 'pending' })
    expect(JSON.stringify(reading)).not.toContain('internal')
    const immediate = await patch({ precheck: { kind: 'http', url } })

    expect(immediate.status).toBe(200)
    expect(await readBack()).not.toHaveProperty('precheckState')
  })

  test('saves public https precheck, rejects unsafe URLs, clears stale state on URL change, and removes on null', async () => {
    const saved = await patch({
      precheck: { kind: 'http', url: 'https://status.example.com/health' },
    })

    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({
      precheck: { kind: 'http', url: 'https://status.example.com/health' },
    })
    expect(await readBack()).toMatchObject({
      precheck: { kind: 'http', origin: 'https://status.example.com' },
    })

    row.precheckState = {
      lastHash: 'old-hash',
      lastCheckedAt: new Date(),
      lastStatus: 'unchanged',
    }

    expect(
      (await patch({ precheck: { kind: 'http', url: 'http://status.example.com/health' } })).status,
    ).toBe(400)
    expect(
      (await patch({ precheck: { kind: 'http', url: 'https://127.0.0.1/health' } })).status,
    ).toBe(400)

    const changedUrl = await patch({
      precheck: { kind: 'http', url: 'https://status.example.com/v2/health' },
    })

    expect(changedUrl.status).toBe(200)
    expect(await changedUrl.json()).toMatchObject({
      precheck: { kind: 'http', url: 'https://status.example.com/v2/health' },
    })
    const afterChange = await readBack()

    expect(afterChange.precheck).toEqual({
      kind: 'http',
      origin: 'https://status.example.com',
    })
    expect(afterChange).not.toHaveProperty('precheckState')

    expect((await patch({ precheck: null })).status).toBe(200)
    const afterRemove = await readBack()

    expect(afterRemove).not.toHaveProperty('precheck')
    expect(afterRemove).not.toHaveProperty('precheckState')
  })

  test('rejects non-443 precheck port and rejects precheck: null on non-cron triggers', async () => {
    expect(
      (await patch({ precheck: { kind: 'http', url: 'https://status.example.com:8443/health' } }))
        .status,
    ).toBe(400)

    row.triggerType = 'webhook'
    delete row.cronExpression
    expect((await patch({ precheck: null })).status).toBe(400)
    expect(
      (await patch({ precheck: { kind: 'http', url: 'https://status.example.com/health' } }))
        .status,
    ).toBe(400)
  })
})
