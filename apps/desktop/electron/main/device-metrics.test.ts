// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import fsPromises from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import os from 'node:os'
import { test } from 'node:test'

import { fullestDisk, noteOomKills, readHostMemory } from './device-metrics.ts'

import type { TestContext } from 'node:test'

const fs = (blocks: number, bfree: number) => ({ blocks, bfree, bsize: 4096 })

test('reports the fullest filesystem, not the largest', () => {
  const root = fs(4_000, 0)
  const data = fs(20_000, 10_000)

  assert.deepEqual(fullestDisk([root, data]), { used: 4_000 * 4096, total: 4_000 * 4096 })
  assert.deepEqual(fullestDisk([data, root]), { used: 4_000 * 4096, total: 4_000 * 4096 })
})

test('a filesystem behind several paths reports what a single disk does', () => {
  const disk = fs(1_000, 250)

  assert.deepEqual(fullestDisk([disk, disk, disk]), fullestDisk([disk]))
  assert.deepEqual(fullestDisk([disk]), { used: 750 * 4096, total: 1_000 * 4096 })
})

test('ignores empty filesystems and fails when nothing could be read', () => {
  assert.deepEqual(fullestDisk([fs(0, 0), fs(100, 50)]), { used: 50 * 4096, total: 100 * 4096 })
  assert.throws(() => fullestDisk([]))
})

const vmstat = (kills: number) => `pgfault 912\noom_kill ${String(kills)}\npgmajfault 3\n`

// The same host process across a dropped tunnel: readings stop while it stalls, and the first one
// after it reconnects sees the rise.
test('an OOM kill is dated when the kernel count rises between readings, not on the first', () => {
  const first = noteOomKills({}, vmstat(2), '2026-11-21T08:00:00.000Z')

  // Kills from before the host started have no time it could honestly give.
  assert.deepEqual(first, { count: 2, at: undefined })
  // Only slow, nothing killed: a dropped tunnel alone says nothing about memory.
  const same = noteOomKills(first, vmstat(2), '2026-11-21T08:05:00.000Z')

  assert.equal(same.at, undefined)
  const killed = noteOomKills(same, vmstat(3), '2026-11-21T08:09:00.000Z')

  assert.deepEqual(killed, { count: 3, at: '2026-11-21T08:09:00.000Z' })
  assert.equal(noteOomKills(killed, vmstat(3), '2026-11-21T09:00:00.000Z').at, killed.at)
})

test('an unreadable or count-less vmstat keeps what was seen', () => {
  const seen = { count: 4, at: '2026-11-21T08:09:00.000Z' }

  assert.equal(noteOomKills(seen, '', '2026-11-21T09:00:00.000Z'), seen)
  assert.equal(noteOomKills(seen, 'pgfault 1\n', '2026-11-21T09:00:00.000Z'), seen)
})

const MIB = 1024 ** 2

/** A Linux machine with 32 GiB, 4 GiB of it available, and these files in `/sys/fs/cgroup`. */
function busyMachine(t: TestContext, cgroup: Record<string, string>) {
  const platform = process.platform
  const files: Record<string, string> = {
    '/proc/meminfo': `MemAvailable: ${String(4 * 1024 ** 2)} kB\n`,
  }

  for (const [name, text] of Object.entries(cgroup)) files[`/sys/fs/cgroup/${name}`] = text
  Object.defineProperty(process, 'platform', { value: 'linux' })
  t.mock.method(os, 'totalmem', () => 32 * 1024 * MIB)
  t.mock.method(fsPromises, 'readFile', async (path: string) => {
    if (files[path] === undefined) throw new Error(`ENOENT: ${path}`)

    return files[path]
  })
  syncBuiltinESMExports()
  t.after(() => {
    Object.defineProperty(process, 'platform', { value: platform })
    t.mock.restoreAll()
    syncBuiltinESMExports()
  })
}

const memoryStat = (cache: number) =>
  `anon 1\nfile ${String(cache)}\ninactive_anon 1\ninactive_file ${String(cache / 2)}\nactive_file ${String(cache / 4)}\nslab_reclaimable ${String(cache / 4)}\nslab 9\n`

test('an idle container with a memory limit does not read the busy machine around it', async (t) => {
  busyMachine(t, {
    'memory.max': `${String(2048 * MIB)}\n`,
    'memory.current': `${String(80 * MIB)}\n`,
    'memory.stat': memoryStat(0),
  })

  assert.deepEqual(await readHostMemory(), { used: 80 * MIB, total: 2048 * MIB })
})

test('a container near its memory limit reads near full, without the cache the kernel can take back', async (t) => {
  busyMachine(t, {
    'memory.max': `${String(2048 * MIB)}\n`,
    'memory.current': `${String(2040 * MIB)}\n`,
    'memory.stat': memoryStat(100 * MIB),
  })

  assert.deepEqual(await readHostMemory(), { used: 1940 * MIB, total: 2048 * MIB })
})

test('without a limit below the memory of the machine, the whole machine is read', async (t) => {
  const machine = { used: 28 * 1024 * MIB, total: 32 * 1024 * MIB }

  const cgroups: Record<string, string>[] = [
    {},
    { 'memory.max': 'max\n' },
    { 'memory.max': `${String(64 * 1024 * MIB)}\n` },
  ]

  for (const cgroup of cgroups)
    await t.test(JSON.stringify(cgroup), async (each) => {
      busyMachine(each, cgroup)
      assert.deepEqual(await readHostMemory(), machine)
    })
})
