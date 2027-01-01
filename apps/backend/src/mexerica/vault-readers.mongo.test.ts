import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { deviceAccessDeps } from '@/lib/agent/devices/box-access'
import { deleteBox, deleteTeamBoxes } from '@/lib/agent/devices/box-delete'
import {
  deleteAgentDevice,
  insertBoxAgentDevice,
  getAgentDevice,
  listTeamBoxes,
  upsertAgentDevice,
} from '@/lib/agent/devices/store'
import { byCodeUnit } from '@/lib/agent/sort-order'
import { closeDb, connectDb, db, withTransaction } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { deleteTeam } from '@/lib/identity/team-removal'
import { useBoxInstaboxAccount } from '@/lib/test/doubles/box-instabox-account'
import { useBoxInstaboxLimit } from '@/lib/test/doubles/box-instabox-limit'
import { useInstaboxMachines } from '@/lib/test/doubles/instabox-machines'
import { useJoinTokens } from '@/lib/test/doubles/join-tokens'
import {
  addVaultDevice,
  approveVaultDevice,
  devices,
  exclusive,
  items,
  linkVaultDevice,
  putVaultItem,
  removeVaultDevice,
} from '@/lib/vault'
import { ids, seedTeam } from '@/mexerica/team-data/origin/fixtures'
import { boxesDomain } from '@/mexerica/team-data/origin/machines'
import { tieAddedDevice } from '@/mexerica/vault-approval/approval'
import { plantCloudDevice } from '@/mexerica/cloud-work/device'
import { protectBox } from '@/mexerica/vault-readers'
import { MARKS_BEGAN, vaultAccount } from '@/mexerica/vault-restart/test-account'
import { entries, putVaultEntry } from '@/mexerica/vault-entries/store'
import { registerAdminDirectoryRoutes } from '@/routes/admin/directory'
import { createAgentDeviceBoxRoutes } from '@/routes/agent/routes-devices-box'
import { registerTeamManagementRoutes } from '@/routes/teams/management'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { AdminVars } from '@/routes/admin/auth'
import type { AgentDeviceRouteDependencies } from '@/routes/agent/routes-devices'

const calls: string[] = []
const key = Buffer.alloc(32, 1).toString('base64')
const keys = (...ids: string[]) => ids.map((deviceId) => ({ deviceId, wrapped: 'fixture' }))
const refusal = { status: 409, code: 'vault_box_in_use' }

useBoxInstaboxAccount({ boxConnection: () => Promise.resolve({} as never) })
useBoxInstaboxLimit({ teamBoxUsage: () => Promise.resolve({ usedVcpus: 0, limitVcpus: null }) })
useJoinTokens({ deleteDeviceJoinTokens: () => Promise.resolve() })
useInstaboxMachines({
  killMachine: (_, id) => {
    calls.push(id)

    return Promise.resolve()
  },
})

async function machine(teamId: string, userId: string) {
  const deviceId = randomUUID()

  await insertBoxAgentDevice(
    userId,
    {
      deviceId,
      label: 'Box',
      platform: 'linux',
      allowLocalExec: true,
      box: { provider: 'instabox', teamId, sandboxId: deviceId },
    },
    undefined,
    true,
  )

  return { userId, deviceId }
}

async function setup() {
  calls.length = 0
  const admin = ids(),
    member = ids()
  const oid = await seedTeam(admin.oid, undefined, [member.oid])
  const teamId = oid.toHexString()
  const user = await vaultAccount(member.hex)
  const computer = await machine(teamId, user)
  const phone = await addVaultDevice(user, 'Phone', key)
  const remote = await addVaultDevice(user, 'Box', key, computer)

  const caller = { sessionId: randomUUID() }

  await tieAddedDevice(user, phone.id, caller.sessionId)
  await approveVaultDevice(user, remote.id, caller)

  return {
    admin: admin.hex,
    user,
    computer,
    phone: phone.id,
    remote: remote.id,
    teamId,
    oid,
    caller,
  }
}

const listed = async (userId: string) =>
  (await devices().find({ userId }).toArray()).map((device) => device._id).toSorted(byCodeUnit)

describe.skipIf(!process.env.TEST_MONGODB_URI)('personal Vault readers', () => {
  beforeAll(async () => {
    process.env.MEXERICA_VAULT_HISTORY_SINCE ??= MARKS_BEGAN
    await connectDb()
  })
  afterAll(closeDb)

  test('a previously hidden team does not lose its last reader during erasure and a verified repair allows retry', async () => {
    const { oid, user, teamId, phone, remote, computer } = await setup()
    const target = { kind: 'team' as const, id: teamId, oid, jobId: 'test', now: new Date() }
    const domain = boxesDomain()
    const item = await putVaultItem(user, 'item', 'fixture', keys(phone, remote), null)

    await db()
      .collection('teams')
      .updateOne({ _id: oid }, { $set: { deletedAt: new Date(0) } })
    await items().updateOne({ userId: user }, { $set: { keys: keys(remote) } })
    const manifest = await domain.discover(target)
    const block = () =>
      withTransaction(async (session) => {
        await domain.block!(target, manifest, session)
      })

    await expect(block()).rejects.toMatchObject(refusal)
    expect(await listTeamBoxes(teamId)).toHaveLength(1)
    expect(await db().collection('mexerica_box_departures').countDocuments({ teamId })).toBe(0)
    expect(await db().collection('agent_devices_forgotten').countDocuments(computer)).toBe(0)
    expect(await items().findOne({ userId: user })).toMatchObject({ keys: keys(remote) })
    await putVaultItem(user, 'item', 'verified', keys(phone), item.updatedAt)
    await block()
    expect(await listTeamBoxes(teamId)).toHaveLength(0)
    expect(await db().collection('mexerica_box_departures').countDocuments({ teamId })).toBe(1)
    expect(await items().findOne({ userId: user })).toMatchObject({ keys: keys(phone) })
    expect(calls).toEqual([])
  })

  test('an older client gets a private conflict on both deletion routes and can retry', async () => {
    const { admin, user, teamId, computer, remote, phone, oid } = await setup()
    const endpoint = new Hono<{ Variables: TeamAuthVariables }>()

    endpoint.onError(errorHandler)
    endpoint.use('*', async (c, next) => {
      c.set('userId', admin)
      c.set('teamId', teamId)
      c.set('teamRole', 'ADMINISTRATOR')
      await next()
    })
    endpoint.route(
      '/agent',
      createAgentDeviceBoxRoutes({
        access: deviceAccessDeps,
        box: { delete: deleteBox },
      } as AgentDeviceRouteDependencies),
    )
    registerTeamManagementRoutes(endpoint)
    const direct = `/agent/devices/${computer.deviceId}/box?teamId=${teamId}`
    const send = (path: string) => endpoint.request(path, { method: 'DELETE' })
    const original = await putVaultItem(user, 'example', 'fixture', keys(phone, remote), null)

    await items().updateOne({ userId: user }, { $set: { keys: keys(remote) } })
    for (const path of [direct, '/']) {
      const result = await send(path)
      const body = await result.text()

      expect(result.status).toBe(409)
      expect(JSON.parse(body)).toMatchObject({ error: { code: refusal.code } })
      for (const hidden of [user, remote, computer.deviceId, 'example', 'fixture'])
        expect(body).not.toContain(hidden)
    }
    expect(await db().collection('teams').findOne({ _id: oid })).not.toHaveProperty('deletedAt')
    expect(calls).toEqual([])
    await putVaultItem(user, 'example', 'replacement', keys(phone), original.updatedAt)
    expect((await send('/')).status).toBe(204)
    expect(calls).toEqual([computer.deviceId])
  })

  test('an administrator of the instance deletes a team and its Boxes under the same rules as its owner', async () => {
    const { user, computer, teamId, remote, phone, oid } = await setup()
    const other = await setup()
    const adminRoutes = new Hono<{ Variables: AdminVars }>()

    registerAdminDirectoryRoutes(adminRoutes)
    const endpoint = new Hono().route('/admin', adminRoutes).onError(errorHandler)
    const send = (id: string) =>
      endpoint.request(`/admin/directory/teams/${id}`, { method: 'DELETE' })
    const original = await putVaultItem(user, 'example', 'fixture', keys(phone, remote), null)

    await items().updateOne({ userId: user }, { $set: { keys: keys(remote) } })
    const refused = await send(teamId)

    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ error: { code: refusal.code } })
    expect(await db().collection('teams').findOne({ _id: oid })).not.toHaveProperty('deletedAt')
    expect(await listTeamBoxes(teamId)).toHaveLength(1)
    expect(calls).toEqual([])

    await putVaultItem(user, 'example', 'replacement', keys(phone), original.updatedAt)
    expect((await send(teamId.toUpperCase())).status).toBe(204)
    expect(await db().collection('teams').findOne({ _id: oid })).toHaveProperty('deletedAt')
    expect(calls).toEqual([computer.deviceId])
    expect(await listTeamBoxes(teamId)).toHaveLength(0)
    expect(await listTeamBoxes(other.teamId)).toHaveLength(1)
    expect((await send(teamId)).status).toBe(404)
  })

  test('two legacy links cannot count one another as personal devices during team removal', async () => {
    const { user, teamId, admin, remote, phone } = await setup()
    const second = await machine(teamId, user)

    await putVaultItem(user, 'example', 'fixture', keys(phone, remote), null)
    await devices().updateOne({ _id: phone }, { $set: { computer: second, desktop: true } })
    await devices().updateOne({ _id: remote }, { $set: { desktop: true } })
    await expect(deleteTeam(teamId, admin)).rejects.toMatchObject(refusal)
    expect(calls).toEqual([])
    expect(await listTeamBoxes(teamId)).toHaveLength(2)
  })

  test('a linked Desktop remains personal; a pending device or a computer cannot replace it', async () => {
    const { user, phone, remote, caller } = await setup()
    const other = await addVaultDevice(user, 'Other', key)
    const entry = randomUUID()
    const write = (ids: string[], revision: number | null) =>
      putVaultEntry(user, entry, {
        summary: 'fixture',
        body: 'fixture',
        keys: keys(...ids),
        revision,
      })

    await expect(putVaultItem(user, 'token', 'fixture', keys(remote), null)).rejects.toMatchObject({
      code: 'vault_personal_reader_required',
    })
    await expect(write([remote, other.id], null)).rejects.toMatchObject({
      code: 'vault_devices_changed',
    })
    await expect(write([remote], null)).rejects.toMatchObject({
      code: 'vault_personal_reader_required',
    })
    const desktop = randomUUID()

    await upsertAgentDevice(user, {
      deviceId: desktop,
      label: 'Desktop',
      platform: 'linux',
      allowLocalExec: false,
    })
    await linkVaultDevice(user, phone, desktop)
    await approveVaultDevice(user, other.id, caller)
    await tieAddedDevice(user, other.id, randomUUID())
    await write([remote, phone], null)
    await expect(write([remote], 1)).rejects.toMatchObject({
      code: 'vault_personal_reader_required',
    })
    await expect(removeVaultDevice(user, phone, caller)).rejects.toMatchObject({
      code: 'vault_personal_reader_required',
    })
    expect(await entries().findOne({ _id: entry })).toMatchObject({
      keys: keys(remote, phone),
      revision: 1,
    })
    expect(await devices().countDocuments({ userId: user })).toBe(3)
  })

  test.each(['vault_items', 'mexerica_vault_entries'])(
    'a previous %s sole reader protects the machine and team until repaired',
    async (name) => {
      const { user, computer, teamId, admin, remote, phone, oid } = await setup()
      const second = await machine(teamId, user)
      const list = await listTeamBoxes(teamId)
      const entry = randomUUID()
      const legacy = db().collection<{
        _id: string
        userId: string
        keys: ReturnType<typeof keys>
      }>(name)

      await legacy.insertOne({ _id: entry, userId: user, keys: keys(remote) })
      await expect(deleteBox(user, computer.deviceId)).rejects.toMatchObject(refusal)
      expect(await deleteTeam(teamId, user, list)).toBe('forbidden')
      await expect(deleteTeam(teamId, admin, list)).rejects.toMatchObject(refusal)
      expect(await db().collection('teams').findOne({ _id: oid })).not.toHaveProperty('deletedAt')
      expect(await listTeamBoxes(teamId)).toHaveLength(2)
      expect(
        await db().collection('agent_devices_forgotten').countDocuments({ userId: user }),
      ).toBe(0)
      expect(calls).toEqual([])
      expect(await legacy.findOne({ _id: entry })).toMatchObject({ keys: keys(remote) })
      await legacy.updateOne({ _id: entry }, { $set: { keys: keys(remote, phone) } })
      expect(await deleteTeam(teamId, admin, list)).toBe('deleted')
      await deleteTeamBoxes(teamId, list)
      expect(new Set(calls)).toEqual(new Set([computer.deviceId, second.deviceId]))
      expect(await machine(teamId, user).catch(() => null)).toBeNull()
      // The deleted Box's copy goes with its key; the personal one stays.
      expect(await legacy.findOne({ _id: entry })).toMatchObject({ keys: keys(phone) })
    },
  )

  test('a legacy link in another account cannot be removed by an administrator', async () => {
    const { user, computer, teamId, admin } = await setup()
    const stranger = await vaultAccount()
    const reader = await addVaultDevice(stranger, 'Other', key)
    const item = await putVaultItem(stranger, 'example', 'value', keys(reader.id), null)

    await devices().updateOne({ _id: reader.id }, { $set: { computer } })
    const error = await deleteTeam(teamId, admin).catch((e: unknown) => e)

    expect(error).toMatchObject(refusal)
    expect(String(error)).not.toContain(stranger)
    expect(String(error)).not.toContain(item.name)
    await expect(deleteBox(user, computer.deviceId)).rejects.toMatchObject(refusal)
    expect(calls).toEqual([])
  })

  test('an active Vault write or a stale Box list interrupts removal before any external operation', async () => {
    const { user, computer, teamId, admin, phone, remote } = await setup()
    const stale = await listTeamBoxes(teamId)

    await machine(teamId, user)
    await expect(deleteTeam(teamId, admin, stale)).rejects.toMatchObject({ code: 'box_busy' })
    await exclusive(user, async () => {
      await expect(deleteBox(user, computer.deviceId)).rejects.toMatchObject({ code: 'vault_busy' })
      await expect(deleteTeam(teamId, admin)).rejects.toMatchObject({ code: 'vault_busy' })
    })
    expect(calls).toEqual([])
    await putVaultItem(user, 'example', 'value', keys(phone, remote), null)
    expect(await deleteBox(user, computer.deviceId)).toBeTrue()
    expect(calls).toEqual([computer.deviceId])
    await expect(addVaultDevice(user, 'late', key, computer)).rejects.toMatchObject({
      code: 'vault_devices_changed',
    })
    expect(await getAgentDevice(user, computer.deviceId)).toBeNull()
    expect(await items().findOne({ userId: user })).toMatchObject({ keys: keys(phone) })
  })

  test('a deleted Box takes its own key out of the Vault, and nothing else', async () => {
    const { user, teamId, computer, phone, remote } = await setup()
    const second = await machine(teamId, user)
    const waiting = await addVaultDevice(user, 'Other Box', key, second)
    const entry = randomUUID()

    await putVaultItem(user, 'example', 'value', keys(phone, remote), null)
    await entries().insertOne({ _id: entry, userId: user, keys: keys(phone, remote) } as never)
    expect(await deleteBox(user, computer.deviceId)).toBeTrue()

    expect(await listed(user)).toEqual([phone, waiting.id].toSorted(byCodeUnit))
    expect(await items().findOne({ userId: user })).toMatchObject({ keys: keys(phone) })
    expect(await entries().findOne({ _id: entry })).toMatchObject({
      keys: keys(phone),
      rekey: true,
    })

    await deleteBox(user, second.deviceId)
    expect(await listed(user)).toEqual([phone])
  })

  test('a cloud computer is no personal device, and takes only its own key out as it goes', async () => {
    const { user, phone, caller } = await setup()
    const own = { workId: randomUUID(), teamId: 'team', userId: user }
    const deviceId = await plantCloudDevice(own, new Date())
    const reader = await addVaultDevice(user, 'Cloud', key, { userId: user, deviceId })

    await approveVaultDevice(user, reader.id, caller)
    await putVaultItem(user, 'shared', 'fixture', keys(phone, reader.id), null)
    expect(
      await linkVaultDevice(user, phone, deviceId).catch((error: { code: string }) => error.code),
    ).toBe('vault_computer_link')
    await items().updateOne({ userId: user }, { $set: { keys: keys(reader.id) } })
    expect(await protectBox(user, deviceId).catch((error: { code: string }) => error.code)).toBe(
      'vault_box_in_use',
    )

    await items().updateOne({ userId: user }, { $set: { keys: keys(phone, reader.id) } })
    await protectBox(user, deviceId)
    await deleteAgentDevice(user, deviceId)
    expect(await listed(user)).not.toContain(reader.id)
    expect((await items().findOne({ userId: user }))?.keys.map((k) => k.deviceId)).toEqual([phone])
  })

  test('only the owner or an administrator takes a Box and its key away', async () => {
    const { admin, user, teamId, computer, phone, remote } = await setup()
    let caller = ids().hex
    const endpoint = new Hono<{ Variables: TeamAuthVariables }>()

    endpoint.onError(errorHandler)
    endpoint.use('*', async (c, next) => {
      c.set('userId', caller)
      await next()
    })
    endpoint.route(
      '/agent',
      createAgentDeviceBoxRoutes({
        access: deviceAccessDeps,
        box: { delete: deleteBox },
      } as AgentDeviceRouteDependencies),
    )
    const send = () =>
      endpoint.request(`/agent/devices/${computer.deviceId}/box?teamId=${teamId}`, {
        method: 'DELETE',
      })

    expect((await send()).ok).toBeFalse()
    expect(await listed(user)).toEqual([phone, remote].toSorted(byCodeUnit))
    caller = admin
    expect((await send()).status).toBe(200)
    expect(await listed(user)).toEqual([phone])
  })

  test("Desktop's own key stays, whatever computer it is linked to", async () => {
    const { user, computer, phone, remote } = await setup()

    await devices().deleteOne({ _id: remote })
    await devices().updateOne({ _id: phone }, { $set: { computer, desktop: true } })
    await deleteBox(user, computer.deviceId)
    expect(await listed(user)).toEqual([phone])
  })

  test('a Box found gone keeps its key when nothing else opens an item', async () => {
    const { user, computer, phone, remote } = await setup()

    await putVaultItem(user, 'example', 'value', keys(phone, remote), null)
    await items().updateOne({ userId: user }, { $set: { keys: keys(remote) } })
    expect(await deleteAgentDevice(user, computer.deviceId)).toBeTrue()
    expect(await listed(user)).toEqual([phone, remote].toSorted(byCodeUnit))
    expect(await items().findOne({ userId: user })).toMatchObject({ keys: keys(remote) })
  })

  test("erasing a team takes its Boxes' keys out of their owners' vaults", async () => {
    const { oid, user, teamId, phone } = await setup()
    const target = { kind: 'team' as const, id: teamId, oid, jobId: 'test', now: new Date() }
    const domain = boxesDomain()

    await db()
      .collection('teams')
      .updateOne({ _id: oid }, { $set: { deletedAt: new Date(0) } })
    const manifest = await domain.discover(target)

    await withTransaction(async (session) => {
      await domain.block!(target, manifest, session)
    })
    expect(await listed(user)).toEqual([phone])
  })
})
