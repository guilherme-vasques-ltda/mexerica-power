// The choice and the notice as they are stored, and who may change the choice.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { deviceAccessDeps } from '@/lib/agent/devices/box-access'
import { agentDevices, getAgentDevice } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { registerBoxIdleRoute } from './routes-devices-box-idle'
import { idleDevices, noteIdle, startIdleNotice } from '@/mexerica/box-idle/store'

import type { AgentDeviceBox } from '@/lib/agent/devices/store'
import type { AuthVariables } from '@/middleware/auth'

const database = Boolean(process.env.TEST_MONGODB_URI)
const teamId = randomUUID()
const host = randomUUID()

async function insert(box: Partial<AgentDeviceBox>) {
  const deviceId = randomUUID()
  const at = new Date()

  await agentDevices().insertOne({
    userId: host,
    deviceId,
    label: 'Box',
    platform: 'linux',
    allowLocalExec: true,
    createdAt: at,
    updatedAt: at,
    access: [{ teamId, everyone: true, userIds: [], managerIds: ['manager'] }],
    box: { provider: 'instabox', teamId, createdBy: 'owner', sandboxId: `sb-${deviceId}`, ...box },
  })

  return deviceId
}

const saved = async (deviceId: string) => (await getAgentDevice(host, deviceId))?.box

function put(actor: string, deviceId: string, minutes: unknown) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', async (c, next) => {
    c.set('userId', actor)
    await next()
  })
  app.onError((error, c) =>
    c.json({}, error instanceof AppError ? (error.status as 404 | 409 | 400) : 500),
  )
  registerBoxIdleRoute(app, {
    access: { ...deviceAccessDeps, role: () => Promise.resolve('EDITOR') },
  })

  return app.request(`/devices/${deviceId}/box/idle?teamId=${teamId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ minutes }),
  })
}

describe.skipIf(!database)('when a computer on a team account pauses', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await agentDevices().deleteMany({ 'box.teamId': teamId })
    await closeDb()
  })

  test('its owner and managers choose, from 5 to 60 minutes or never', async () => {
    const id = await insert({ accountId: 'account', idleMinutes: 15 })

    expect(await (await put('manager', id, 30)).json()).toEqual({ idle: { minutes: 30 } })
    expect((await saved(id))?.idleMinutes).toBe(30)
    expect((await put('owner', id, 0)).status).toBe(200)
    expect((await saved(id))?.idleMinutes).toBe(0)
    expect((await put('someone', id, 5)).status).toBe(404)
    for (const wrong of [4, 61, 7.5, '15', null])
      expect((await put('owner', id, wrong)).status).not.toBe(200)
    expect((await saved(id))?.idleMinutes).toBe(0)
  })

  test("the server's own account has no such choice", async () => {
    expect((await put('owner', await insert({}), 15)).status).toBe(409)
  })

  test('the notice starts once, and choosing ends it', async () => {
    const id = await insert({ accountId: 'account' })
    const read = async () => (await getAgentDevice(host, id))!
    const first = new Date('2026-12-01T00:00:00Z')

    expect((await startIdleNotice(await read(), first)).box?.idleNoticeAt).toEqual(first)
    await startIdleNotice(await read(), new Date('2026-12-09T00:00:00Z'))
    expect((await saved(id))?.idleNoticeAt).toEqual(first)
    expect((await put('owner', id, 60)).status).toBe(200)
    expect(await saved(id)).not.toHaveProperty('idleNoticeAt')
  })

  test('only those that may pause are looked at, and notes come and go', async () => {
    const on = await insert({ accountId: 'account', idleMinutes: 0 })
    const untold = await insert({ accountId: 'account' })
    const due = await insert({ accountId: 'account', idleMinutes: 5 })
    const ids = (await idleDevices()).map((device) => device.deviceId)

    expect(ids).toContain(due)
    expect(ids).not.toContain(on)
    expect(ids).not.toContain(untold)
    const at = new Date('2026-12-22T00:00:00Z')

    await noteIdle({ userId: host, deviceId: due }, { servedAt: at })
    expect((await saved(due))?.servedAt).toEqual(at)
    await noteIdle({ userId: host, deviceId: due }, { servedAt: undefined })
    expect(await saved(due)).not.toHaveProperty('servedAt')
  })
})
