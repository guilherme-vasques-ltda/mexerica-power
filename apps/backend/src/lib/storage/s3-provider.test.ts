import { expect, test } from 'bun:test'

import { servedContentType } from './content-headers'
import { S3StorageProvider } from './s3-provider'

import { config } from '@/config'

test('upload signature binds Content-Length to the declared size', async () => {
  const original = config.fileTransfer.s3

  config.fileTransfer.s3 = {
    bucket: 'test-transfers',
    region: 'us-east-1',
    accessKeyId: 'test',
    secretAccessKey: 'test-secret',
    endpoint: undefined,
    publicEndpoint: undefined,
  }
  try {
    const provider = S3StorageProvider.fromConfig()
    const first = new URL((await provider.presignUpload('object', null, 60, 100)).url)
    const second = new URL((await provider.presignUpload('object', null, 60, 101)).url)

    expect(first.searchParams.get('X-Amz-SignedHeaders')?.split(';')).toContain('content-length')
    expect(first.searchParams.get('X-Amz-Signature')).not.toBe(
      second.searchParams.get('X-Amz-Signature'),
    )
  } finally {
    config.fileTransfer.s3 = original
  }
})

test('presigned URLs use the public endpoint when one is set', async () => {
  const original = config.fileTransfer.s3

  config.fileTransfer.s3 = {
    bucket: 'test-transfers',
    region: 'us-east-1',
    accessKeyId: 'test',
    secretAccessKey: 'test-secret',
    endpoint: 'http://rustfs:9000',
    publicEndpoint: 'http://storage.example.test:9000',
  }
  try {
    const provider = S3StorageProvider.fromConfig()
    const upload = new URL((await provider.presignUpload('object', null, 60, 100)).url)
    const download = new URL(
      (
        await provider.presignDownload(
          { bucket: 'test-transfers', region: 'us-east-1', key: 'object' },
          'file.pdf',
          60,
        )
      ).url,
    )

    for (const url of [upload, download]) {
      expect(url.origin).toBe('http://storage.example.test:9000')
      expect(url.pathname).toBe('/test-transfers/object')
    }
  } finally {
    config.fileTransfer.s3 = original
  }
})

test('a download is served with the type on the record, not the one it was stored with', async () => {
  const original = config.fileTransfer.s3

  config.fileTransfer.s3 = {
    bucket: 'test-transfers',
    region: 'us-east-1',
    accessKeyId: 'test',
    secretAccessKey: 'test-secret',
    endpoint: undefined,
    publicEndpoint: undefined,
  }
  try {
    const provider = S3StorageProvider.fromConfig()
    const ref = { bucket: 'test-transfers', region: 'us-east-1', key: 'object' }
    const served = async (contentType?: string) =>
      new URL((await provider.presignDownload(ref, 'a.png', 60, contentType)).url).searchParams.get(
        'response-content-type',
      )

    expect(await served(servedContentType('image/png'))).toBe('image/png')
    expect(await served(servedContentType(null))).toBe('application/octet-stream')
    expect(await served(servedContentType('image/png\r\nx: y'))).toBe('application/octet-stream')
    expect(await served(servedContentType('image/png;x, image/svg+xml'))).toBe('image/png')
    expect(await served(servedContentType('image/png, image/svg+xml'))).toBe(
      'application/octet-stream',
    )
    expect(await served()).toBeNull()
  } finally {
    config.fileTransfer.s3 = original
  }
})

test('an internal endpoint without a public one is refused instead of signing unreachable URLs', () => {
  const original = config.fileTransfer.s3

  for (const endpoint of [
    'http://rustfs:9000',
    'http://localhost:9000',
    'http://127.0.0.1:9000',
    'http://10.0.0.5:9000',
    'http://172.20.1.2:9000',
    'http://192.168.1.10:9000',
  ]) {
    config.fileTransfer.s3 = {
      bucket: 'test-transfers',
      region: 'us-east-1',
      accessKeyId: 'test',
      secretAccessKey: 'test-secret',
      endpoint,
      publicEndpoint: undefined,
    }
    expect(() => S3StorageProvider.fromConfig()).toThrow('File transfer storage is not configured')
  }
  config.fileTransfer.s3 = original
})

test('a public endpoint signs fine, and the same internal one is allowed with a public override', async () => {
  const original = config.fileTransfer.s3

  config.fileTransfer.s3 = {
    bucket: 'test-transfers',
    region: 'auto',
    accessKeyId: 'test',
    secretAccessKey: 'test-secret',
    endpoint: 'https://abc123.r2.cloudflarestorage.com',
    publicEndpoint: undefined,
  }
  try {
    const provider = S3StorageProvider.fromConfig()
    const upload = new URL((await provider.presignUpload('object', null, 60, 100)).url)

    expect(upload.origin).toBe('https://abc123.r2.cloudflarestorage.com')
  } finally {
    config.fileTransfer.s3 = original
  }
})

test('a head request the store leaves unanswered is sent again', async () => {
  const original = config.fileTransfer.s3
  let requests = 0
  const server = Bun.serve({
    port: 0,
    fetch: () => {
      requests += 1

      return requests === 1
        ? new Promise<Response>(() => undefined)
        : new Response(null, { headers: { 'content-length': '0' } })
    },
  })

  config.fileTransfer.s3 = {
    bucket: 'test-transfers',
    region: 'us-east-1',
    accessKeyId: 'test',
    secretAccessKey: 'test-secret',
    endpoint: `http://127.0.0.1:${String(server.port)}`,
    publicEndpoint: 'https://files.example.test',
  }
  try {
    const head = await S3StorageProvider.fromConfig().headObject({
      bucket: 'test-transfers',
      region: 'us-east-1',
      key: 'object',
    })

    expect(head?.size).toBe(0)
    expect(requests).toBe(2)
  } finally {
    config.fileTransfer.s3 = original
    await server.stop(true)
  }
  // Under 10 s, when Bun.serve would close the silent connection itself.
}, 8_000)

test.each([502, 503])(
  'a head request rides out one second of %d responses',
  async (status) => {
    const original = config.fileTransfer.s3
    let firstSeen = 0
    const server = Bun.serve({
      port: 0,
      fetch: () => {
        firstSeen ||= Date.now()

        return Date.now() - firstSeen < 1000
          ? new Response(null, { status })
          : new Response(null, { headers: { 'content-length': '0' } })
      },
    })

    config.fileTransfer.s3 = {
      bucket: 'test-transfers',
      region: 'us-east-1',
      accessKeyId: 'test',
      secretAccessKey: 'test-secret',
      endpoint: `http://127.0.0.1:${String(server.port)}`,
      publicEndpoint: 'https://files.example.test',
    }
    try {
      const head = await S3StorageProvider.fromConfig().headObject({
        bucket: 'test-transfers',
        region: 'us-east-1',
        key: 'object',
      })

      expect(head?.size).toBe(0)
    } finally {
      config.fileTransfer.s3 = original
      await server.stop(true)
    }
  },
  20_000,
)
