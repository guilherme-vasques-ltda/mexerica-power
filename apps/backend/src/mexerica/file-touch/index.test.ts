import { expect, test } from 'bun:test'

import { FileTouchIndex } from './index'

import type { FileTouchScope } from './index'
import type { LineRange } from './activity'

const scope = (sessionId: string, overrides: Partial<FileTouchScope> = {}): FileTouchScope => ({
  teamId: 'team',
  sessionId,
  runtimeId: 'runtime',
  root: '/checkout',
  ownerId: 'owner',
  actorId: 'owner',
  attachmentId: `session-${sessionId}`,
  runtimeRoute: 'fixture-route',
  ...overrides,
})
const defer = async () => 'defer' as const

test.each([
  [[10, 30], [25, 45], 'Possible overlap'],
  [[10, 20], [60, 80], 'Different lines in the same file'],
  [[10, 20], undefined, 'Possible overlap'],
] satisfies [LineRange, LineRange | undefined, string][])(
  'classifies a read %j against a write %j',
  (read, write, label) => {
    const index = new FileTouchIndex()
    const target = index.start(scope('target'), defer)
    const source = index.start(scope('source'), defer)

    target.record({ mode: 'read', path: 'a.ts', range: read })
    source.record({ mode: 'read', path: 'a.ts' })
    expect(index.pending(scope('target'))).toBeUndefined()
    source.record({ mode: 'write', path: 'a.ts', range: write })
    expect(index.pending(scope('target'))?.text).toContain(`${label}: "a.ts"`)
    expect(index.pending(scope('source'))).toBeUndefined()
    target.stop()
  },
)

test.each([[undefined], [[20, 20]]] satisfies [LineRange | undefined][])(
  'keeps possible overlap after compacting a recent range %j and expires the summary',
  (range) => {
    let now = 1_000_000
    const index = new FileTouchIndex(() => now)
    const readerScope = scope('reader')
    const reader = index.start(readerScope, defer, () => false)
    const writer = index.start(scope('writer'), defer)
    const write = { mode: 'write', path: 'a.ts', range: [20, 20] } as const

    reader.record({ mode: 'read', path: 'a.ts', range })
    now += 1
    reader.record({ mode: 'read', path: 'a.ts', range: [1, 1] })
    now += 60_000
    for (let line = 2; line <= 8; line++)
      reader.record({ mode: 'read', path: 'a.ts', range: [line, line] })
    writer.record(write)
    const pending = index.pending(readerScope)

    expect(pending?.text).toContain('Possible overlap: "a.ts"')
    pending?.accepted()
    now += 60_000
    index.expire()
    writer.record(write)
    expect(index.pending(readerScope)?.text).toContain('Different lines in the same file: "a.ts"')
  },
)

test('scopes warnings by team, runtime, route, worktree, owner and acting user', () => {
  const index = new FileTouchIndex()
  const variants = [
    { teamId: 'other' },
    { runtimeId: 'other' },
    { runtimeRoute: 'other' },
    { root: '/isolated-copy' },
    { ownerId: 'other' },
    { actorId: 'other' },
  ]
  const writer = index.start(scope('writer'), defer)

  for (const [i, variant] of variants.entries())
    index.start(scope(`reader${i}`, variant), defer).record({ mode: 'read', path: 'a.ts' })
  writer.record({ mode: 'write', path: 'a.ts' })
  expect(variants.map((variant, i) => index.pending(scope(`reader${i}`, variant)))).toEqual(
    Array(variants.length).fill(undefined),
  )
})

test('caps a burst at 12 unique notices and prefers a possible overlap', () => {
  const index = new FileTouchIndex()
  const reader = index.start(scope('reader'), defer)
  const writer = index.start(scope('writer'), defer)

  for (let i = 0; i < 24; i++) {
    const path = `a${i}.ts`

    reader.record({ mode: 'read', path, range: [1, 9] })
    writer.record({ mode: 'write', path, range: [20, 21] })
    writer.record({ mode: 'write', path, range: [20, 21] })
  }
  writer.record({ mode: 'write', path: 'a23.ts', range: [2, 3] })
  expect(index.pending(scope('reader'))?.text.split('\n').slice(1)).toHaveLength(12)
  expect(index.pending(scope('reader'))?.text.split('\n')[1]).toBe(
    '- Possible overlap: "a23.ts", lines 2–3',
  )
  reader.stop()
  index.pending(scope('reader'))?.accepted()
  expect(index.pending(scope('reader'))).toBeUndefined()
})

test('stops matching ended turns and removes pending notices on attachment release or TTL', () => {
  let now = 1_000_000
  const index = new FileTouchIndex(() => now)
  const reader = scope('reader')
  const writer = index.start(scope('writer'), defer)
  let old = index.start(reader, defer)

  old.record({ mode: 'read', path: 'a.ts' })
  old.stop()
  writer.record({ mode: 'write', path: 'a.ts' })
  expect(index.pending(reader)).toBeUndefined()
  old = index.start(reader, defer)
  old.record({ mode: 'read', path: 'a.ts' })
  now += 120_001
  index.expire()
  writer.record({ mode: 'write', path: 'a.ts' })
  expect(index.pending(reader)).toBeUndefined()
  old.record({ mode: 'read', path: 'a.ts' })
  writer.record({ mode: 'write', path: 'a.ts' })
  expect(index.pending(reader)).toBeDefined()
  expect(index.pending({ ...reader, attachmentId: 'replacement' })).toBeUndefined()
  index.release(reader.teamId, reader.sessionId, 'other-attachment')
  expect(index.pending(reader)).toBeDefined()
  index.release(reader.teamId, reader.sessionId, reader.attachmentId)
  old.record({ mode: 'read', path: 'a.ts' })
  writer.record({ mode: 'write', path: 'a.ts' })
  expect(index.pending(reader)).toBeUndefined()
})

test('does not add expired fallback to a subsequent turn', () => {
  let now = 1_000_000
  const index = new FileTouchIndex(() => now)
  const reader = index.start(scope('reader'), defer)
  const writer = index.start(scope('writer'), defer)

  reader.record({ mode: 'read', path: 'a.ts' })
  writer.record({ mode: 'write', path: 'a.ts' })
  reader.stop()
  expect(index.pending(scope('reader'))).toBeDefined()
  now += 120_001
  expect(index.pending(scope('reader'))).toBeUndefined()
  index.expire()
  expect(index.pending(scope('reader'))).toBeUndefined()
})

test('keeps a non-delivered notice for the next admitted prompt, not a new automatic turn', async () => {
  const index = new FileTouchIndex(Date.now, 1)
  const receiver = Promise.withResolvers<void>()
  const reader = index.start(scope('reader'), async () => {
    receiver.resolve()

    return 'defer'
  })
  const writer = index.start(scope('writer'), defer)
  const timeout = setTimeout(() => receiver.reject(new Error('No delivery attempt')), 1_000)

  try {
    reader.record({ mode: 'read', path: 'sample.ts' })
    writer.record({ mode: 'write', path: 'sample.ts' })
    await receiver.promise
    await Promise.resolve()
    await Promise.resolve()
    reader.stop()
    const fallback = index.pending(scope('reader'))

    expect(fallback?.text).toContain('"sample.ts"')
    expect(index.pending(scope('reader'))?.text).toBe(fallback?.text)
    expect(index.pending(scope('reader', { actorId: 'someone-else' }))).toBeUndefined()
    fallback?.accepted()
    expect(index.pending(scope('reader'))).toBeUndefined()
  } finally {
    clearTimeout(timeout)
    reader.stop()
    writer.stop()
  }
})
