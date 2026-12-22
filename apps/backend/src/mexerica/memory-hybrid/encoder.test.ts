// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, expect, test } from 'bun:test'

import { closeLocalEncoder, encoderStatus, localEncoder, watchEncoderFailure } from './encoder'

let directory = ''

afterEach(async () => {
  closeLocalEncoder()
  watchEncoderFailure()
  if (directory) await rm(directory, { force: true, recursive: true })
  directory = ''
})

async function worker() {
  directory = await mkdtemp(join(tmpdir(), 'memory worker '))
  const node = Bun.which('node')

  if (!node) throw new Error('Node is required')
  await writeFile(join(directory, 'node-path.txt'), node + '\n')
  await writeFile(
    join(directory, 'worker.mjs'),
    `
    import {createInterface} from 'node:readline'
    const lines=createInterface({input:process.stdin})
    if(process.env.MONGODB_URI || process.env.HOME || process.env.PATH)process.exit(1)
    if(process.permission.has('fs.read','/') || process.permission.has('fs.write') ||
      process.permission.has('child')) process.exit(1)
    console.log(JSON.stringify({ready:true}))
    for await(const line of lines){
      const {id,texts}=JSON.parse(line)
      if(texts[0]==='error'){ console.log(JSON.stringify({id,error:true}));continue }
      if(texts[0]==='slow') await new Promise(resolve=>setTimeout(resolve,80))
      const vectors=texts.map(()=>[1,...Array(383).fill(0)])
      console.log(JSON.stringify({id,vectors:texts[0]==='bad'?[[1]]:vectors}))
    }
  `,
  )
  expect(localEncoder(directory)).toBeUndefined()
  for (let i = 0; i < 200; i++) {
    const current = localEncoder(directory)

    if (current) return current
    await Bun.sleep(10)
  }
  throw new Error('Offline test worker did not become ready')
}

test('disabled, relative or absent installations do not block text search', () => {
  expect(localEncoder()).toBeUndefined()
  expect(localEncoder('relative')).toBeUndefined()
  expect(localEncoder(join(tmpdir(), crypto.randomUUID()))).toBeUndefined()
})

test('offline transport has no inherited secrets and drains late responses without reordering', async () => {
  const ready = await worker()
  const expired = ready.encode(['slow'], 10)
  const queued = ready.encode(['queued'], 20)
  const good = ready.encode(['one', 'two'], 1500)

  await expect(Promise.allSettled([expired, queued])).resolves.toMatchObject([
    { status: 'rejected' },
    { status: 'rejected' },
  ])
  expect(await good).toHaveLength(2)
  expect(localEncoder(directory)).toBe(ready)
  await expect(ready.encode(['x'.repeat(1001)], 10)).rejects.toThrow('unavailable')
  await expect(ready.encode([], 10)).rejects.toThrow('unavailable')
  await expect(ready.encode(Array<string>(17).fill('over'), 10)).rejects.toThrow('unavailable')
})

test('malformed output rejects in-flight calls and closes the worker', async () => {
  const ready = await worker()
  const calls = await Promise.allSettled([
    ready.encode(['bad'], 1000),
    ready.encode(['second'], 1000),
  ])

  expect(calls.map((r) => r.status)).toEqual(['rejected', 'rejected'])
  expect(localEncoder(directory)).toBeUndefined()
})

test('a full queue declines the ninth job without affecting admitted jobs', async () => {
  const ready = await worker()
  const accepted = Array.from({ length: 8 }, (_, i) =>
    ready.encode([i === 0 ? 'slow' : 'next'], 1500),
  )

  await expect(ready.encode(['excess'], 1000)).rejects.toThrow('unavailable')
  expect(await Promise.all(accepted)).toHaveLength(8)
})

test('a failed batch does not interrupt the next valid batch', async () => {
  const ready = await worker()
  const calls = await Promise.allSettled([
    ready.encode(['error'], 1000),
    ready.encode(['next'], 1000),
  ])

  expect(calls.map((r) => r.status)).toEqual(['rejected', 'fulfilled'])
  expect(localEncoder(directory)).toBe(ready)
})

test('a missing executable fails closed and a corrected installation can be selected', async () => {
  const broken = await mkdtemp(join(tmpdir(), 'unavailable memory worker '))

  try {
    await writeFile(join(broken, 'node-path.txt'), join(broken, 'missing-executable'))
    expect(localEncoder(broken)).toBeUndefined()
    await Bun.sleep(50)
    expect(localEncoder(broken)).toBeUndefined()
    const ready = await worker()

    expect(await ready.encode(['next'], 1000)).toHaveLength(1)
  } finally {
    await rm(broken, { force: true, recursive: true })
  }
})

test('status follows a disabled, broken, ready and crashed installation', async () => {
  const failures: string[] = []

  watchEncoderFailure(() => failures.push('failed'))
  expect(encoderStatus()).toBe('off')
  expect(encoderStatus('')).toBe('off')
  expect(encoderStatus('relative')).toBe('failed')
  const missing = join(tmpdir(), crypto.randomUUID())

  localEncoder(missing)
  localEncoder(missing)
  expect(encoderStatus(missing)).toBe('failed')
  expect(failures).toHaveLength(1)
  const ready = await worker()

  expect(encoderStatus(directory)).toBe('ready')
  await expect(ready.encode(['bad'], 1000)).rejects.toThrow('unavailable')
  for (let i = 0; i < 200 && encoderStatus(directory) !== 'failed'; i++) await Bun.sleep(10)
  expect(encoderStatus(directory)).toBe('failed')
  expect(failures).toHaveLength(2)
  closeLocalEncoder()
  await Bun.sleep(50)
  expect(failures).toHaveLength(2)
})

test('a worker that dies while warming up is reported once', async () => {
  const failures: string[] = []

  watchEncoderFailure(() => failures.push('failed'))
  directory = await mkdtemp(join(tmpdir(), 'memory worker '))
  await writeFile(join(directory, 'node-path.txt'), Bun.which('node') ?? '')
  await writeFile(join(directory, 'worker.mjs'), 'process.exit(1)')
  localEncoder(directory)
  expect(encoderStatus(directory)).toBe('loading')
  for (let i = 0; i < 300 && encoderStatus(directory) !== 'failed'; i++) await Bun.sleep(10)
  localEncoder(directory)
  expect(encoderStatus(directory)).toBe('failed')
  expect(failures).toHaveLength(1)
})
