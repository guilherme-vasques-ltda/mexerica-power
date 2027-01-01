import '@/routes/agent'

import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'
import { agent } from '@/routes/agent/router'

import { storageObjectKey } from './object-key'
import { counts } from './quota'
import { botStorageRoot } from './root'
import { botStorageCapabilities, createBotStorageRoutes } from './routes'

useIdentity({ authenticateToken: async () => ({ user: { id: '64b5f1c2e4b0a1d2c3e4f5a6' } }) })

let enabled = false
const routes = new Hono()
  .use('*', requireAuth)
  .route(
    '/agent',
    createBotStorageRoutes({
      settings: () => ({
        enabled,
        shared: false,
        dir: '',
        maxFileBytes: 1,
        trashDays: 1,
        concurrentUploads: 1,
        s3: false,
        s3Endpoints: [],
        encryptionKeyId: 'v1',
        managed: null,
        freeBytes: 0,
        alertBytes: null,
      }),
    }),
  )
  .onError(errorHandler)
const real = new Hono().route('/agent', agent).onError(errorHandler)

type App = { request: (path: string, init: RequestInit) => Response | Promise<Response> }
const capabilities = (app: App = routes) =>
  app.request('/agent/mexerica-storage/capabilities', {
    headers: { Authorization: 'Bearer test-token' },
  })

test('capabilities are absent while the flag is off, so an app shows nothing new', async () => {
  expect(botStorageCapabilities({ enabled: false })).toEqual({})
  enabled = false
  expect(await (await capabilities()).json()).toEqual({})
  expect((await capabilities(real)).status).toBe(200)
  expect(await (await capabilities(real)).json()).toEqual({})
})

test('capabilities announce bot storage once the operator turns it on', async () => {
  enabled = true
  expect(await (await capabilities()).json()).toEqual({
    botStorage: true,
    botStorageQuota: true,
    botStorageBackup: true,
  })
})

test('an app that asks a server without the flag for a backup gets a plain not found', async () => {
  enabled = false
  for (const path of ['backup', 'conversations/export']) {
    const response = await routes.request(`/agent/bots/bot-1/mexerica-storage/${path}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
      body: '{}',
    })

    expect(response.status).toBe(404)
  }
})

test('capabilities need a signed-in caller', async () => {
  const response = await routes.request('/agent/mexerica-storage/capabilities')

  expect(response.status).toBe(401)
})

test('an object key is made of ids only', () => {
  expect(storageObjectKey('team1', 'bot', 'space_1', 'file-1')).toBe(
    'mexerica/v1/team1/bot/space_1/file-1',
  )
  for (const bad of ['..', '../x', 'a/b', '', 'a b', 'x'.repeat(129), 'á']) {
    expect(() => storageObjectKey(bad, 'bot', 'space', 'file')).toThrow()
    expect(() => storageObjectKey('team', 'bot', bad, 'file')).toThrow()
    expect(() => storageObjectKey('team', 'bot', 'space', bad)).toThrow()
  }
})

test('the disk root is ~/.mexerica/storage unless the operator picks an absolute folder', () => {
  expect(botStorageRoot('', '/home/ana')).toBe('/home/ana/.mexerica/storage')
  expect(botStorageRoot('/srv/files/')).toBe('/srv/files')
  expect(() => botStorageRoot('relative/dir')).toThrow()
})

test('the disk root never lands in Nuphos’s folder or a session home', () => {
  expect(() => botStorageRoot('/home/ana/.nuphos/storage')).toThrow()
  expect(() => botStorageRoot('/home/ana/.mexerica/session-homes/x')).toThrow()
  expect(() => botStorageRoot('/srv/x/../../home/ana/.nuphos')).toThrow()
  expect(() => botStorageRoot('/home/ana/.NUPHOS/storage')).toThrow()
  expect(() => botStorageRoot('/home/ana/Session-Homes')).toThrow()
})

test('the disk root never reaches Nuphos’s folder through a link', () => {
  const base = mkdtempSync(join(tmpdir(), 'bot-storage-root-'))

  try {
    mkdirSync(join(base, '.nuphos'))
    symlinkSync(join(base, '.nuphos'), join(base, 'link'))
    expect(() => botStorageRoot(join(base, 'link', 'storage'))).toThrow()
    expect(() => botStorageRoot(join(base, 'link'))).toThrow()
    symlinkSync(join(base, '.nuphos', 'later'), join(base, 'dangling'))
    expect(() => botStorageRoot(join(base, 'dangling'))).toThrow()
    expect(() => botStorageRoot(join(base, 'dangling', 'storage'))).toThrow()
    expect(botStorageRoot(join(base, 'ok', 'storage'))).toBe(join(base, 'ok', 'storage'))
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('only a server whose operator set up their own bucket offers its free space', () => {
  const managed = {
    endpoint: 'https://bucket.example.test',
    bucket: 'arquivos',
    region: 'auto',
    accessKeyId: 'id',
    secretAccessKey: 'segredo',
  }

  expect(botStorageCapabilities({ enabled: true, managed: null })).not.toHaveProperty(
    'botStorageManaged',
  )
  expect(botStorageCapabilities({ enabled: true })).not.toHaveProperty('botStorageManaged')
  expect(botStorageCapabilities({ enabled: false, managed })).toEqual({})
  expect(botStorageCapabilities({ enabled: true, managed })).toMatchObject({
    botStorageManaged: true,
  })
  expect(JSON.stringify(botStorageCapabilities({ enabled: true, managed }))).not.toContain(
    'bucket.example.test',
  )
})

test('moving files is announced only with own buckets on, so an old app or server never sees it', () => {
  expect(botStorageCapabilities({ enabled: true })).not.toHaveProperty('botStorageMove')
  expect(botStorageCapabilities({ enabled: false, s3: true })).toEqual({})
  expect(botStorageCapabilities({ enabled: true, s3: true })).toMatchObject({
    botStorageS3: true,
    botStorageMove: true,
  })
})

test('the computer option is announced only where the operator turned it on', () => {
  expect(botStorageCapabilities({ enabled: true, device: true })).toMatchObject({
    botStorageDevice: true,
  })
  expect(botStorageCapabilities({ enabled: true })).not.toHaveProperty('botStorageDevice')
  expect(botStorageCapabilities({ enabled: true, device: false })).not.toHaveProperty(
    'botStorageDevice',
  )
  expect(botStorageCapabilities({ enabled: false, device: true })).toEqual({})
  // A file on a person's computer takes none of the room the operator gives.
  expect(
    counts({ provider: 'device', teamId: 't', spaceId: 's', userId: 'u', deviceId: 'd' }),
  ).toBe(false)
  expect(counts({ provider: 'local' })).toBe(true)
})

test('own places for documents are announced with shared spaces only (MEP-427)', () => {
  expect(botStorageCapabilities({ enabled: true, shared: true })).toMatchObject({
    botStorageDocuments: true,
    driveOwnPlace: true,
    driveMove: true,
    driveFolders: true,
    driveCopyKey: true,
  })
  expect(botStorageCapabilities({ enabled: true })).not.toHaveProperty('driveFolders')
  expect(botStorageCapabilities({ enabled: true })).not.toHaveProperty('driveOwnPlace')
  expect(botStorageCapabilities({ enabled: true })).not.toHaveProperty('driveMove')
  expect(botStorageCapabilities({ enabled: true })).not.toHaveProperty('driveCopyKey')
  expect(botStorageCapabilities({ enabled: false, shared: true })).toEqual({})
})

test('publishing pages is announced only where the server can publish', () => {
  expect(botStorageCapabilities({ enabled: true, pages: true })).toMatchObject({
    botPages: true,
    botPagesAssemble: true,
  })
  expect(botStorageCapabilities({ enabled: true, pages: false })).not.toHaveProperty('botPages')
  expect(botStorageCapabilities({ enabled: true, pages: false })).not.toHaveProperty(
    'botPagesAssemble',
  )
})
