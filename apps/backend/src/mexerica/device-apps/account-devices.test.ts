import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useAgentDevicePresence } from '@/lib/test/doubles/agent-devices-presence'
import { useDb } from '@/lib/test/doubles/db'

import { iphoneApps } from './account-devices'
import { READY_DEVICE_APPS } from './policy'
import { createDeviceAppsRoutes } from './routes'

import type { DeviceAppInstallation, DeviceAppInstallationStore } from './installations'
import type { AuthVariables } from '@/middleware/auth'
import type { Db, Document } from 'mongodb'

const NOW = new Date('2026-12-21T12:00:00Z')
const LATER = new Date('2026-12-28T12:00:00Z')
const TEAM = '000000000000000000000003'
const PIXEL = new ObjectId('00000000000000000000000a')
const TABLET = new ObjectId('00000000000000000000000b')

const install = (id: string, fields: Partial<DeviceAppInstallation> = {}) =>
  ({
    _id: id,
    userId: 'ana',
    label: 'iPhone',
    platform: 'ios',
    operations: ['calendar.status', 'calendar.list_events', 'location.current_location'],
    sealsLocation: true,
    credentialHash: 'SECRET-HASH',
    credentialExpiresAt: LATER,
    slot: 0,
    createdAt: NOW,
    lastSeenAt: NOW,
    ...fields,
  }) satisfies DeviceAppInstallation

let computers: Document[] = []
let sessions: Document[] = []
let installs: DeviceAppInstallation[] = []
let members: string[] = []
const reads: { name: string; filter: Document; projection: Document }[] = []

beforeEach(() => {
  reads.length = 0
  members = ['ana', 'bia']
  computers = [
    { userId: 'ana', deviceId: 'mac', label: 'Studio', platform: 'darwin', model: 'Mac mini' },
    { userId: 'ana', deviceId: 'pc', label: 'PC', platform: 'win32' },
    { userId: 'ana', deviceId: 'tux', label: 'Tux', platform: 'linux' },
    { userId: 'ana', deviceId: 'joined', label: 'Joined', platform: 'darwin', credentialHash: 'H' },
    { userId: 'ana', deviceId: 'box', label: 'Box', platform: 'linux', box: {} },
    {
      userId: 'bia',
      deviceId: 'bia-mac',
      label: 'Bia',
      platform: 'darwin',
      access: [{ teamId: TEAM }],
    },
  ]
  const session = {
    userId: 'ana',
    client: 'nuphos-android/1.0.0',
    expiresAt: LATER,
    ip: '192.0.2.1',
  }

  sessions = [
    { ...session, _id: PIXEL },
    { ...session, _id: TABLET },
    { ...session, _id: new ObjectId(), expiresAt: NOW },
    { ...session, _id: new ObjectId(), client: 'nuphos-desktop/1.0.0' },
    { ...session, _id: new ObjectId(), client: 'not nuphos-android/1.0.0' },
    { ...session, _id: new ObjectId(), userId: 'bia' },
  ]
  installs = [
    install('ios_ana'),
    install('ios_old', { label: 'Old iPhone', operations: [] }),
    install('ios_lapsed', { credentialExpiresAt: NOW }),
    install('ios_bia', { userId: 'bia' }),
  ]
})

const matches = (row: Document, filter: Document) =>
  row.userId === filter.userId &&
  (!filter.box || !row.box) &&
  (!filter.platform || filter.platform.$in.includes(row.platform)) &&
  (!filter.client || filter.client.test(row.client)) &&
  (!filter.expiresAt || row.expiresAt > filter.expiresAt.$gt)

useDb({
  db: () =>
    ({
      collection: (name: string) => ({
        find: (filter: Document, { projection }: { projection: Document }) => {
          const source = { agent_devices: computers, user_sessions: sessions }[name]

          if (!source) throw new Error(`Unexpected read: ${name}`)
          reads.push({ name, filter, projection })
          const cursor = {
            sort: () => cursor,
            limit: () => cursor,
            toArray: async () => source.filter((row) => matches(row, filter)),
          }

          return cursor
        },
      }),
    }) as unknown as Db,
})
useAgentDevicePresence({
  isDevicePresent: (_userId, deviceId) => Promise.resolve(deviceId === 'mac'),
})

function ask(userId = 'ana', { teamId = TEAM, enabled = true, session = String(PIXEL) } = {}) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('userId', userId)
    if (session) c.set('sessionId', session)
    await next()
  })
  app.route(
    '/',
    createDeviceAppsRoutes({
      settings: () => ({ enabled }),
      member: async (id) => members.includes(id),
      now: () => NOW,
      // Everyone's installs, so the route itself has to keep to the person's.
      installations: () =>
        ({ list: async () => installs }) as unknown as DeviceAppInstallationStore,
    }),
  )

  return app.request(`/mexerica-device-apps/account-devices?teamId=${teamId}`)
}

test('lists only the person’s own devices, and says what each can connect, or nothing when not verified', async () => {
  const res = await ask()

  expect(res.status).toBe(200)
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  expect(await res.json()).toEqual({
    devices: [
      {
        deviceId: 'mac',
        label: 'Studio',
        platform: 'macos',
        model: 'Mac mini',
        online: true,
      },
      { deviceId: 'pc', label: 'PC', platform: 'windows', online: false, apps: [] },
      { deviceId: 'tux', label: 'Tux', platform: 'linux', online: false, apps: [] },
      { deviceId: 'joined', label: 'Joined', platform: 'macos', online: false, apps: [] },
      { deviceId: 'ios_ana', label: 'iPhone', platform: 'ios', apps: ['calendar', 'location'] },
      { deviceId: 'ios_old', label: 'Old iPhone', platform: 'ios', apps: [] },
      { deviceId: 'android_1', platform: 'android', current: true, apps: [] },
      { deviceId: 'android_2', platform: 'android', apps: [] },
    ],
  })
})

test('no secret, address or version leaves the server, and only the needed fields are read', async () => {
  const body = await (await ask()).text()

  expect(body).not.toContain(String(PIXEL))
  expect(body).not.toContain(String(TABLET))
  expect(body).not.toMatch(/hash|credential|192\.0\.2|1\.0\.0|operations|slot/i)
  expect(reads.map(({ name, projection }) => ({ name, projection }))).toEqual([
    {
      name: 'agent_devices',
      projection: { _id: 0, deviceId: 1, label: 1, platform: 1, credentialHash: 1, model: 1 },
    },
    { name: 'user_sessions', projection: { _id: 1 } },
  ])
  expect(reads.every(({ filter }) => filter.userId === 'ana')).toBe(true)
})

test('a teammate sees their own devices, never the other person’s', async () => {
  const { devices } = (await (await ask('bia')).json()) as { devices: { deviceId: string }[] }

  expect(devices.map((d) => d.deviceId)).toEqual([
    'bia-mac',
    'ios_bia',
    expect.stringMatching(/^android_/),
  ])
})

test('a device removed or signed out is gone from the next read', async () => {
  computers = []
  installs = []
  sessions = []
  expect(await (await ask()).json()).toEqual({ devices: [] })
})

test('someone out of the team, a bad team, no session or the feature off read nothing', async () => {
  members = ['bia']
  expect((await ask()).status).toBe(403)
  members = ['ana']
  expect((await ask('ana', { teamId: 'nope' })).status).toBe(400)
  expect((await ask('ana', { session: '' })).status).toBe(403)
  expect((await ask('ana', { enabled: false })).status).toBe(404)
  expect(reads).toEqual([])
})

test('an iPhone connects only what it runs: status alone is not enough, nor an unsealed location', () => {
  const apps = (operations: string[], sealsLocation = false) =>
    iphoneApps({ operations, sealsLocation }, READY_DEVICE_APPS)

  expect(apps(['calendar.status', 'contacts.status'])).toEqual([])
  expect(apps(['contacts.search_contacts', 'notes.read_note'])).toEqual(['contacts'])
  expect(apps(['location.current_location'])).toEqual([])
  expect(apps(['location.current_location'], true)).toEqual(['location'])
  expect(apps(['health.status'])).toEqual([])
  expect(apps(['health.daily_summary'])).toEqual(['health'])
})
