// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { mkdtempSync, promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'

import { syncSharedSkills } from './merge'
import * as store from './skills-s3'
import { getScopeSyncRevision } from './sync'

import type { SkillsS3Client } from './skills-s3'

const TEAM_ID = '64f1a2b3c4d5e6f7a8b9c0d2'
const TEAM_SCOPE = `teams/${TEAM_ID}`
const savedS3 = { ...config.skillsStore.s3 }
const savedCacheDir = config.skillsStore.cacheDir
const savedNoProxy = process.env.NO_PROXY
const cacheDir = mkdtempSync(path.join(tmpdir(), 'merge-sync-test-'))
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// The client ports a server saw: one per connection opened to it.
const ports = new Set<number>()
let lists = 0
let server: ReturnType<typeof Bun.serve>

beforeAll(() => {
  process.env.NO_PROXY = '127.0.0.1,localhost'
  server = Bun.serve({
    port: 0,
    fetch(request, self) {
      ports.add(self.requestIP(request)!.port)
      lists += 1

      return new Response(
        '<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>',
      )
    },
  })
})

beforeEach(() => {
  config.skillsStore.cacheDir = cacheDir
  Object.assign(config.skillsStore.s3, {
    bucket: 'skills-bucket',
    region: 'us-east-1',
    accessKeyId: 'key',
    secretAccessKey: 'secret',
    endpoint: `http://127.0.0.1:${String(server.port ?? 0)}`,
  })
})

afterEach(async () => {
  Object.assign(config.skillsStore.s3, savedS3)
  config.skillsStore.cacheDir = savedCacheDir
  await fs.rm(cacheDir, { recursive: true, force: true })
})

afterAll(async () => {
  if (savedNoProxy === undefined) delete process.env.NO_PROXY
  else process.env.NO_PROXY = savedNoProxy
  await server.stop(true)
})

/** Runs one shared sync against a store whose LISTs answer as `list` says. */
async function syncWith(list: (scope: 'global' | 'team') => Promise<void>): Promise<void> {
  const fake = {
    listUnderPrefix: async (prefix: string) => {
      await list(prefix.startsWith('teams/') ? 'team' : 'global')

      return []
    },
  } as unknown as SkillsS3Client
  const spy = spyOn(store, 'getSkillsStore').mockReturnValue(fake)

  try {
    await syncSharedSkills(TEAM_ID)
  } finally {
    spy.mockRestore()
  }
}

test('repeated syncs list both scopes every time and open no new connections', async () => {
  // Over plain HTTP the SDK creates its connection pool on first use, so two overlapping first
  // requests can each create one and the first is dropped. The second sync fills the kept pool.
  for (let i = 0; i < 2; i += 1) await syncSharedSkills(TEAM_ID)
  const opened = [...ports]

  lists = 0
  for (let i = 0; i < 5; i += 1) await syncSharedSkills(TEAM_ID)

  expect(lists).toBe(10)
  expect([...ports]).toEqual(opened)
})

test('the global and team scopes are listed at the same time', async () => {
  let listing = 0
  let peak = 0

  await syncWith(async () => {
    listing += 1
    peak = Math.max(peak, listing)
    await sleep(20)
    listing -= 1
  })

  expect(peak).toBe(2)
})

test.each([
  ['global', TEAM_SCOPE],
  ['team', 'global'],
] as const)('a failed %s sync still waits for the other scope', async (failing, other) => {
  await syncWith(async (scope) => {
    if (scope === failing) throw new Error('store unavailable')
    await sleep(20)
  })

  // Written last by a sync: the caller reads the cache only after both have stopped writing.
  expect(await getScopeSyncRevision(other)).not.toBeNull()
})

test('one deadline for both scopes, late success and failure allow the next refresh', async () => {
  const pending = Promise.withResolvers<void>()
  const fake = {
    listUnderPrefix: async (prefix: string) => {
      await pending.promise
      if (prefix.startsWith('teams/')) throw new Error('late')

      return []
    },
  } as unknown as SkillsS3Client
  const spy = spyOn(store, 'getSkillsStore').mockReturnValue(fake)

  try {
    const missing = await Promise.race([syncSharedSkills(TEAM_ID, 20), sleep(500)])

    expect(missing).toEqual(new Set(['global', TEAM_SCOPE]))
  } finally {
    pending.resolve()
    await syncSharedSkills(TEAM_ID)
    spy.mockRestore()
  }
  expect(await syncSharedSkills(TEAM_ID)).toEqual(new Set<string>())
})
