// Delivered work against a real MongoDB, with machines that are folders here and run the commands a
// cloud computer runs: what is kept, what comes back, and what never goes when keeping failed.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'

import { cloudMachines } from '../box-drivers/machines'

import { cloudBench, LIMITS } from './bench.fixture'
import { startCloudComputer } from './computer'
import { cloudDeviceId } from './device'
import { dropKept, keptWork } from './kept'
import { wakeCloudComputer } from './place'
import { openSpanOf } from './spans'
import { sweepCloudWork } from './sweep'

import type { CloudWorkOwner } from './computer'

const WORKSPACE = '.local/share/mexerica/agent/users/person/workspace'
const HOME = `.local/share/mexerica/agent/users/person/pi-home/.mexerica/session-homes/abc`

describe.skipIf(!process.env.TEST_MONGODB_URI)('delivered cloud work', () => {
  const root = mkdtempSync(join(tmpdir(), 'cloud-work-'))
  const before = { ...config.mexericaCloudWork }
  let broken: '' | 'pack' | 'send' | 'store' = ''
  let during: () => unknown = () => undefined
  let bench = cloudBench()
  let work: CloudWorkOwner
  let team = ''

  const disk = (machineId: string) => join(root, 'machines', machineId)
  const put = (machineId: string, path: string, content: string) => {
    mkdirSync(dirname(join(disk(machineId), path)), { recursive: true })
    writeFileSync(join(disk(machineId), path), content)
  }
  const has = (machineId: string, path: string) => existsSync(join(disk(machineId), path))
  const at = (machineId: string, path: string) => readFileSync(join(disk(machineId), path), 'utf8')
  /** The real command, in a folder of its own, where stopping the host stops nothing here. */
  const step = (machineId: string, command: string, env: Record<string, string>) => {
    const bin = join(root, 'bin')

    mkdirSync(disk(machineId), { recursive: true })
    if (command === 'install') return ''
    during()
    if (broken === 'pack' && command.includes('--create')) throw new Error('no room')
    if (broken === 'send' && command.includes('--upload-file')) throw new Error('no network')

    // eslint-disable-next-line sonarjs/no-os-command-from-path -- Runs the product's own command on temporary folders, where a stand-in comes first.
    return execFileSync('bash', ['-c', command.replace(/^install\n/u, '')], {
      env: { ...env, HOME: disk(machineId), PATH: `${bin}:${process.env.PATH ?? ''}` },
      encoding: 'utf8',
    })
  }
  const start = async () => {
    const answer = await startCloudComputer(work, bench.deps)

    if ('refused' in answer) throw new Error(answer.refused)
    expect(await answer.done).toBe(true)
    const row = await bench.machines.findByWork(work.workId)

    if (!row?.machineId || !row.deviceId) throw new Error('not recorded')

    return { ...row, machineId: row.machineId, deviceId: row.deviceId }
  }
  const deliver = async (deviceId: string) => {
    bench.delivered.add(deviceId)
    await sweepCloudWork(bench.deps)
  }

  beforeAll(async () => {
    await connectDb()
    mkdirSync(join(root, 'bin'))
    for (const name of ['systemctl', 'pkill']) {
      writeFileSync(join(root, 'bin', name), '#!/bin/sh\nexit 0\n')
      chmodSync(join(root, 'bin', name), 0o755)
    }
  })
  beforeEach(async () => {
    await cloudMachines().deleteMany({})
    await keptWork().deleteMany({})
    Object.assign(config.mexericaCloudWork, { files: { dir: join(root, 'kept', randomUUID()) } })
    broken = ''
    during = () => undefined
    bench = cloudBench(undefined, step)
    bench.deps.openStage = async (_teamId, size) => {
      const file = join(root, randomUUID())
      const url = pathToFileURL(file).href

      return {
        uploadUrl: url,
        downloadUrl: url,
        read: async () => {
          expect(readFileSync(file).byteLength).toBe(size)
          // One byte changed on the way to where it lasts.
          if (broken === 'store')
            writeFileSync(file, Buffer.from(readFileSync(file)).fill(0, 20, 21))

          return new Blob([readFileSync(file)]).stream()
        },
        fill: async (body) => writeFileSync(file, Buffer.from(await new Response(body).bytes())),
        drop: async () => {
          rmSync(file)
        },
      }
    }
    team = `team-${randomUUID()}`
    work = { workId: `work-${randomUUID()}`, teamId: team, userId: 'person' }
    bench.limits.set(team, LIMITS)
  })
  afterAll(async () => {
    Object.assign(config.mexericaCloudWork, before)
    await agentDevices().deleteMany({ cloudWork: { $exists: true } })
    rmSync(root, { recursive: true, force: true })
    await closeDb()
  })

  test('its files are kept and its computer goes; the next one starts with them', async () => {
    const first = await start()

    put(first.machineId, `${WORKSPACE}/report 1.txt`, 'one')
    put(first.machineId, `${WORKSPACE}/site/.git/HEAD`, 'ref: refs/heads/mine')
    put(first.machineId, `${WORKSPACE}/mexerica-secret-1/0/key`, 'secret')
    put(first.machineId, `${WORKSPACE}/.claude/skills.builtin.1/SKILL.md`, 'ours')
    put(first.machineId, `${HOME}/notes.md`, 'home')
    put(first.machineId, `${HOME}/.pi/agent/auth.json`, 'sign-in')
    put(first.machineId, 'Downloads/a.pdf', 'pdf')
    put(first.machineId, '.ssh/id', 'sign-in')
    await deliver(first.deviceId)

    expect(bench.api.sandboxes.size).toBe(0)
    expect(await bench.machines.findByWork(work.workId)).toBeNull()
    expect(await openSpanOf(first._id)).toBeNull()
    expect(bench.released).toEqual([first.deviceId])
    // The conversation keeps its place while it has no machine.
    expect(bench.removed).toEqual([])
    expect(await agentDevices().countDocuments({ deviceId: first.deviceId })).toBe(1)

    bench.delivered.clear()
    const second = await start()

    expect(second.machineId).not.toBe(first.machineId)
    expect(second.deviceId).toBe(first.deviceId)
    expect(at(second.machineId, `${WORKSPACE}/report 1.txt`)).toBe('one')
    expect(at(second.machineId, `${WORKSPACE}/site/.git/HEAD`)).toBe('ref: refs/heads/mine')
    expect(at(second.machineId, `${HOME}/notes.md`)).toBe('home')
    expect(at(second.machineId, 'Downloads/a.pdf')).toBe('pdf')
    for (const left of [
      `${WORKSPACE}/mexerica-secret-1`,
      `${WORKSPACE}/.claude/skills.builtin.1`,
      `${HOME}/.pi`,
      '.ssh',
    ])
      expect(has(second.machineId, left)).toBe(false)

    put(second.machineId, `${WORKSPACE}/report 2.txt`, 'two')
    rmSync(join(disk(second.machineId), 'Downloads'), { recursive: true })
    await deliver(second.deviceId)
    expect(await keptWork().countDocuments({ workId: work.workId })).toBe(1)
    bench.delivered.clear()
    const third = await start()

    expect(at(third.machineId, `${WORKSPACE}/report 1.txt`)).toBe('one')
    expect(at(third.machineId, `${WORKSPACE}/report 2.txt`)).toBe('two')
    expect(has(third.machineId, 'Downloads')).toBe(false)
  })

  test.each(['pack', 'send', 'store'] as const)(
    'nothing goes when its files could not be kept (%s), and the next time they are',
    async (how) => {
      const row = await start()

      put(row.machineId, `${WORKSPACE}/only-here.txt`, 'mine')
      broken = how
      await deliver(row.deviceId)

      expect(bench.api.server.machineState(row.machineId)).toBe('paused')
      expect(at(row.machineId, `${WORKSPACE}/only-here.txt`)).toBe('mine')
      expect(await keptWork().countDocuments({ workId: work.workId, ready: true })).toBe(0)

      broken = ''
      expect((await start()).machineId).toBe(row.machineId)
      await sweepCloudWork(bench.deps)
      expect(bench.api.sandboxes.size).toBe(0)
      expect(await keptWork().countDocuments({ workId: work.workId })).toBe(1)
    },
  )

  test('what was asked while its files were packed goes on, on the same computer', async () => {
    const row = await start()

    during = () => bench.working.add(row.deviceId)
    await deliver(row.deviceId)
    expect(bench.api.sandboxes.has(row.machineId)).toBe(true)
    expect(await openSpanOf(row._id)).not.toBeNull()
  })

  test('work not handed over keeps its computer', async () => {
    const row = await start()

    await sweepCloudWork(bench.deps)
    expect(bench.api.server.machineState(row.machineId)).toBe('running')
  })

  test('a message sent while the machine is going waits for the next one', async () => {
    const row = await start()
    const device = { userId: 'person', deviceId: row.deviceId, cloudWork: work }

    // Every try of this sweep: as it delivers, and again with whatever is still ending.
    for (let tries = 0; tries < 10; tries += 1) bench.api.fail('DELETE', 503, 'unavailable')
    await deliver(row.deviceId)
    expect((await bench.machines.findByWork(work.workId))?.endingAt).toBeDefined()
    expect(await wakeCloudComputer(device, bench.deps, bench.now())).toBe(true)

    await sweepCloudWork(bench.deps)
    expect(bench.api.sandboxes.size).toBe(0)
    expect(await agentDevices().countDocuments({ deviceId: row.deviceId })).toBe(1)
  })

  test('nobody else is given the files, and a deleted team leaves none', async () => {
    const row = await start()

    put(row.machineId, `${WORKSPACE}/mine.txt`, 'mine')
    await deliver(row.deviceId)
    bench.delivered.clear()
    work = { ...work, userId: 'other' }
    const theirs = await start()

    expect(theirs.deviceId).toBe(cloudDeviceId(work))
    expect(has(theirs.machineId, `${WORKSPACE}/mine.txt`)).toBe(false)
    await dropKept({ teamId: team })
    expect(await keptWork().countDocuments({ teamId: team })).toBe(0)
  })
})
