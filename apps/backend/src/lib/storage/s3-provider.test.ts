import { expect, spyOn, test } from 'bun:test'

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

test('getObject reads bounded bytes, returns null on 404/NoSuchKey, and aborts over maxBytes', async () => {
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
    const ref = { bucket: 'test-transfers', region: 'us-east-1', key: 'doc.pdf' }
    const client = (provider as unknown as { client: { send: (cmd: unknown) => Promise<unknown> } })
      .client

    using sendOk = spyOn(client, 'send').mockResolvedValue({
      ContentLength: 5,
      Body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3]))
          controller.enqueue(new Uint8Array([4, 5]))
          controller.close()
        },
      }),
    })

    expect(await provider.getObject(ref, 10)).toEqual(new Uint8Array([1, 2, 3, 4, 5]))
    sendOk.mockRestore()

    using send404 = spyOn(client, 'send').mockRejectedValue(
      Object.assign(new Error('NoSuchKey'), {
        name: 'NoSuchKey',
        $metadata: { httpStatusCode: 404 },
      }),
    )

    expect(await provider.getObject(ref, 10)).toBeNull()
    send404.mockRestore()

    using sendBig = spyOn(client, 'send').mockResolvedValue({
      Body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(6))
          controller.enqueue(new Uint8Array(6))
          controller.close()
        },
      }),
    })

    expect(await provider.getObject(ref, 10)).toBeNull()
    sendBig.mockRestore()
  } finally {
    config.fileTransfer.s3 = original
  }
})
