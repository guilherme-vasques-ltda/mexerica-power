import assert from 'node:assert/strict'
import { test } from 'node:test'

import { connectBody, connectDraft, connectProblems, parseConnectPage } from './connect.ts'
import { parseStorageCapabilities } from './contract.ts'
import { openUploadSlot } from './client.ts'
import { runStoragePlace, storagePlaceRequest } from './places.ts'
import { parsePendingUpload, uploadSlotRequest } from './upload.ts'

import type { StorageRequest } from './client.ts'
import type { ConnectInput } from './connect.ts'

const SERVICES = [
  { id: 'r2', label: 'Cloudflare R2', endpoint: 'required' },
  { id: 'aws', label: 'Amazon S3', endpoint: 'none' },
  { id: 'b2', label: 'Backblaze B2', endpoint: 'required' },
  { id: 'bunny', label: 'Bunny Storage', endpoint: 'required', testing: true },
  { id: 'mamute', label: 'Mamute Cloud', endpoint: 'required' },
  { id: 's3', label: 'S3', endpoint: 'required' },
]
const CONNECTION = {
  id: 'c1',
  service: 'b2',
  bucket: 'fotos-da-familia',
  region: 'us-west-004',
  endpoint: 'https://s3.us-west-004.backblazeb2.com',
  accessKeyIdTail: '7Q2K',
  state: 'ok',
  createdAt: '2026-12-19T10:00:00.000Z',
  updatedAt: '2026-12-19T10:00:00.000Z',
}
const VALID: Record<string, ConnectInput> = {
  r2: {
    service: 'r2',
    bucket: 'fotos',
    region: '',
    endpoint: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com',
    accessKeyId: 'AKIAEXAMPLE1',
    secretAccessKey: 'segredo-de-teste-123',
  },
  aws: {
    service: 'aws',
    bucket: 'fotos',
    region: 'sa-east-1',
    endpoint: '',
    accessKeyId: 'AKIAEXAMPLE1',
    secretAccessKey: 'segredo-de-teste-123',
  },
  b2: {
    service: 'b2',
    bucket: 'fotos',
    region: '',
    endpoint: 'https://s3.us-west-004.backblazeb2.com/',
    accessKeyId: '004abc0000000000000001',
    secretAccessKey: 'segredo-de-teste-123',
  },
  bunny: {
    service: 'bunny',
    bucket: 'fotos',
    region: '',
    endpoint: 'https://de-s3.storage.bunnycdn.com',
    accessKeyId: 'zona',
    secretAccessKey: 'senha-da-zona-1234',
  },
  mamute: {
    service: 'mamute',
    bucket: 'fotos',
    region: '',
    endpoint: 'https://s3-us-east-1.mamutecloud.com',
    accessKeyId: 'MAMUTEKEY1',
    secretAccessKey: 'segredo-de-teste-123',
  },
}

test('the connect page rides on the own-bucket switch: botStorageMove comes only with it', () => {
  assert.equal(parseStorageCapabilities({ botStorage: true }).move, undefined)
  assert.equal(parseStorageCapabilities({ botStorage: true, botStorageMove: true }).move, true)
})

test('the page lists the services this app explains, in its order, and never a key', () => {
  const page = parseConnectPage({ connection: null, services: [...SERVICES].reverse() })

  assert.deepEqual(
    page.services.map((service) => [service.id, service.testing]),
    [
      ['r2', false],
      ['aws', false],
      ['b2', false],
      ['bunny', true],
      ['mamute', false],
    ],
  )
  assert.equal(page.connection, null)
  const connected = parseConnectPage({
    connection: { ...CONNECTION, secretAccessKey: 'nunca', secret: 'nunca' },
    services: SERVICES,
  })

  assert.deepEqual(connected.connection, {
    service: 'b2',
    label: 'Backblaze B2',
    bucket: 'fotos-da-familia',
    region: 'us-west-004',
    endpoint: 'https://s3.us-west-004.backblazeb2.com',
    keyTail: '7Q2K',
    state: 'ok',
  })
  assert.ok(!JSON.stringify(connected).includes('nunca'))
})

test('an old or odd answer shows no bucket and no service', () => {
  assert.deepEqual(parseConnectPage({}), { connection: null, services: [] })
  assert.deepEqual(parseConnectPage(null), { connection: null, services: [] })
  assert.equal(
    parseConnectPage({ connection: { ...CONNECTION, state: 'weird' }, services: SERVICES })
      .connection,
    null,
  )
  assert.deepEqual(parseConnectPage({ services: [{ id: 'r2' }, 'x', { label: 'y' }] }).services, [])
})

test('each service accepts its own address or region, and the app sends only that', () => {
  for (const input of Object.values(VALID))
    assert.deepEqual(connectProblems(input), [], input.service)
  assert.deepEqual(connectBody(VALID.aws!), {
    service: 'aws',
    bucket: 'fotos',
    region: 'sa-east-1',
    accessKeyId: 'AKIAEXAMPLE1',
    secretAccessKey: 'segredo-de-teste-123',
  })
  assert.deepEqual(connectBody({ ...VALID.b2!, bucket: ' fotos ' }), {
    service: 'b2',
    bucket: 'fotos',
    endpoint: 'https://s3.us-west-004.backblazeb2.com',
    accessKeyId: '004abc0000000000000001',
    secretAccessKey: 'segredo-de-teste-123',
  })
})

test('what the server would refuse is caught before the test', () => {
  const r2 = VALID.r2!

  assert.deepEqual(connectProblems({ ...r2, bucket: 'Fotos_Grandes' }), ['bucket'])
  assert.deepEqual(connectProblems({ ...r2, endpoint: 'https://s3.us-west-004.backblazeb2.com' }), [
    'endpoint',
  ])
  assert.deepEqual(connectProblems({ ...r2, endpoint: `${r2.endpoint}/fotos` }), ['endpoint'])
  assert.deepEqual(connectProblems({ ...r2, endpoint: r2.endpoint.replace('https', 'http') }), [
    'endpoint',
  ])
  assert.deepEqual(
    connectProblems({ ...r2, endpoint: 'https://r2.cloudflarestorage.com.evil.test' }),
    ['endpoint'],
  )
  assert.deepEqual(connectProblems({ ...VALID.bunny!, endpoint: 'https://storage.bunnycdn.com' }), [
    'endpoint',
  ])
  assert.deepEqual(connectProblems({ ...VALID.aws!, region: 'São Paulo' }), ['region'])
  assert.deepEqual(connectProblems({ ...r2, accessKeyId: 'abc', secretAccessKey: 'curta' }), [
    'accessKeyId',
    'secretAccessKey',
  ])
  assert.deepEqual(connectProblems({ ...r2, secretAccessKey: 'tem espaço no meio' }), [
    'secretAccessKey',
  ])
})

test('a change keeps the service, bucket and address, never the keys', () => {
  const page = parseConnectPage({ connection: CONNECTION, services: SERVICES })

  assert.deepEqual(connectDraft(page.services, page.connection), {
    service: 'b2',
    bucket: 'fotos-da-familia',
    region: '',
    endpoint: 'https://s3.us-west-004.backblazeb2.com',
    accessKeyId: '',
    secretAccessKey: '',
  })
  assert.equal(connectDraft(page.services, null).service, 'r2')
  assert.equal(connectDraft(page.services, null).bucket, '')
})

test('connect, disconnect and the page go to the team connection route', async () => {
  assert.deepEqual(storagePlaceRequest('team1', { kind: 'connectPage' }), {
    method: 'GET',
    path: '/agent/teams/team1/mexerica-storage/connection',
  })
  assert.deepEqual(storagePlaceRequest('team1', { kind: 'disconnect' }), {
    method: 'DELETE',
    path: '/agent/teams/team1/mexerica-storage/connection',
  })
  const put = storagePlaceRequest('team1', { kind: 'connect', input: VALID.bunny! })

  assert.equal(put.method, 'PUT')
  assert.deepEqual(put.body, {
    service: 'bunny',
    bucket: 'fotos',
    endpoint: 'https://de-s3.storage.bunnycdn.com',
    accessKeyId: 'zona',
    secretAccessKey: 'senha-da-zona-1234',
  })
  assert.throws(() => storagePlaceRequest('../x', { kind: 'disconnect' }))
  const request: StorageRequest = async (method) =>
    method === 'DELETE' ? { ok: true } : { connection: CONNECTION, services: SERVICES }

  assert.equal(await runStoragePlace(request, 'team1', { kind: 'disconnect' }), null)
  assert.equal(
    (await runStoragePlace(request, 'team1', { kind: 'connectPage' })).connection?.bucket,
    'fotos-da-familia',
  )
})

test('an upload asks the server for a slot in the open folder and takes only a PUT link', () => {
  assert.deepEqual(
    uploadSlotRequest('bot1', 'team1', {
      folder: 'recebidos',
      name: 'nota.pdf',
      size: 1200,
      contentType: 'application/pdf',
    }),
    {
      method: 'POST',
      path: '/agent/bots/bot1/mexerica-storage/files?teamId=team1',
      body: { folder: 'recebidos', name: 'nota.pdf', size: 1200, contentType: 'application/pdf' },
    },
  )
  const file = {
    id: 'f1',
    folder: 'recebidos',
    name: 'nota.pdf',
    size: 1200,
    state: 'pending',
    createdAt: CONNECTION.createdAt,
    updatedAt: CONNECTION.createdAt,
  }
  const upload = { method: 'PUT', url: 'https://servidor.test/mexerica-storage/objects/t1' }

  assert.equal(parsePendingUpload({ file, upload })?.file.id, 'f1')
  assert.equal(parsePendingUpload({ file, upload: { ...upload, method: 'GET' } }), null)
  assert.equal(parsePendingUpload({ file }), null)
  assert.equal(parsePendingUpload({ upload }), null)
})

test('an upload link outside the app server is never taken', async () => {
  const file = {
    id: 'f1',
    folder: 'recebidos',
    name: 'nota.pdf',
    size: 1200,
    state: 'pending',
    createdAt: CONNECTION.createdAt,
    updatedAt: CONNECTION.createdAt,
  }
  const answer = (url: string) => async () => ({ file, upload: { method: 'PUT', url } })
  const server = 'https://servidor.test'
  const slot = { folder: 'recebidos', name: 'nota.pdf', size: 1200, contentType: 'application/pdf' }

  assert.deepEqual(
    await openUploadSlot(
      answer(`${server}/mexerica-storage/objects/t1`),
      server,
      'team1',
      'bot1',
      slot,
    ),
    { name: 'nota.pdf', url: `${server}/mexerica-storage/objects/t1` },
  )
  for (const url of [
    'https://outro.test/mexerica-storage/objects/t1',
    `${server}/mexerica-storage/objects/t1?x=1`,
    `${server}/agent/files`,
  ])
    await assert.rejects(openUploadSlot(answer(url), server, 'team1', 'bot1', slot))
})
