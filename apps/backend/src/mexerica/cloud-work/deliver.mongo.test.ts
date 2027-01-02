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
import { agentConversations } from '@/lib/agent/db/shared'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { botDeletions } from '../bot-deletion/store'
import { cloudMachines } from '../box-drivers/machines'
import { runtimeMoveUpdate } from '../conversation-move/move-update'

import { cloudBench, LIMITS } from './bench.fixture'
import { endCloudWork, startCloudComputer } from './computer'
import { cloudDeviceId, cloudWorkRuntime } from './device'
import { dropKept, isKept, keepFiles, keptFiles, keptWork } from './kept'
import { dropLeftKept } from './left-behind'
import { wakeCloudComputer } from './place'
import { closeSpan, openSpanOf } from './spans'
import { sweepCloudWork } from './sweep'

import type { CloudWorkOwner } from './computer'
import type { BotDeletion } from '../bot-deletion/store'
import type { AgentConversation } from '@/lib/agent/db/shared'

const WORKSPACE = '.local/share/mexerica/agent/users/person/workspace'
const SECRET = '.mexerica-attachments/mexerica-secret-1/0/key'
const HOME = `.local/share/mexerica/agent/users/person/pi-home/.mexerica/session-homes/abc`

describe.skipIf(!process.env.TEST_MONGODB_URI)('delivered cloud work', () => {
  const root = mkdtempSync(join(tmpdir(), 'cloud-work-'))
  const before = { ...config.mexericaCloudWork }
  let broken: '' | 'pack' | 'send' | 'store' = ''
  /** What the computer has before any work, as the provider leaves it. */
  let provided = ''
  let during: (command: string) => unknown = (command) => command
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
    if (command.startsWith('install'))
      for (const path of provided.split(' ').filter(Boolean)) put(machineId, path, 'provider')
    during(command)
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
    // The stand-in provider names its machines the same in every test.
    rmSync(join(root, 'machines'), { recursive: true, force: true })
    broken = ''
    provided = ''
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
    put(first.machineId, `${WORKSPACE}/${SECRET}`, 'secret')
    put(first.machineId, `${WORKSPACE}/.claude/skills.builtin.1/aws/SKILL.md`, 'ours')
    put(first.machineId, `${WORKSPACE}/.claude/skills.builtin.1/.installed.json`, '{"aws":"1"}')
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
      `${WORKSPACE}/${SECRET}`,
      `${WORKSPACE}/.claude/skills.builtin.1/aws`,
      `${HOME}/.pi`,
      '.ssh',
    ])
      expect(has(second.machineId, left)).toBe(false)

    put(second.machineId, `${WORKSPACE}/report 2.txt`, 'two')
    rmSync(join(disk(second.machineId), 'Downloads'), { recursive: true })
    bench.pass(1)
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

  test('hidden files the work made go along; what the computer had before, and sign-ins, do not', async () => {
    provided = '.hermes/late .config/desktop/a .profile'
    const row = await start()
    const made = [
      '.projeto/a.txt',
      '.config/tool/settings.json',
      '.local/share/tool/data',
      `${HOME}/.rascunho/a.txt`,
      `${HOME}/.config/tool/settings.json`,
      `${HOME}/.agents/skills/mine/SKILL.md`,
      `${WORKSPACE}/.env`,
      `${WORKSPACE}/repo/mexerica-secret-notes.md`,
      `${WORKSPACE}/.claude/skills.builtin.1/mine/SKILL.md`,
      `${WORKSPACE}/a 'quoted' | name\nwith a line.txt`,
    ]
    const left = [
      '.ssh/id',
      '.config/gh/hosts.yml',
      '.local/share/mexerica/agent/users/person/codex-home/auth.json',
      '.cache/x',
      `${HOME}/.pi/agent/auth.json`,
      `${HOME}/.config/gcloud/key`,
      `${WORKSPACE}/.claude/skills.builtin.1/aws/SKILL.md`,
      '.config/desktop/a',
    ]

    for (const path of [...made, ...left]) put(row.machineId, path, path)
    put(row.machineId, `${WORKSPACE}/.claude/skills.builtin.1/.installed.json`, '{"aws":"1"}')
    provided = ''
    await deliver(row.deviceId)
    bench.delivered.clear()
    const next = await start()

    for (const path of made) expect(at(next.machineId, path)).toBe(path)
    for (const path of left) expect([path, has(next.machineId, path)]).toEqual([path, false])
  })

  test('two servers at once keep the files, and only then does the machine go', async () => {
    for (let tries = 0; tries < 10; tries += 1) {
      work = { ...work, workId: `work-${randomUUID()}` }
      bench.delivered.clear()
      const row = await start()

      put(row.machineId, `${WORKSPACE}/only.txt`, 'mine')
      bench.delivered.add(row.deviceId)
      await Promise.all([sweepCloudWork(bench.deps), sweepCloudWork(bench.deps)])
      expect(bench.api.sandboxes.has(row.machineId)).toBe(false)
      expect(await keptWork().countDocuments({ workId: work.workId, ready: true })).toBe(1)
      bench.delivered.clear()
      expect(at((await start()).machineId, `${WORKSPACE}/only.txt`)).toBe('mine')
      await endCloudWork(work, bench.deps)
    }
  })

  test('a server whose claim another took over deletes nothing', async () => {
    const row = await start()

    put(row.machineId, `${WORKSPACE}/only.txt`, 'mine')
    during = () =>
      cloudMachines().updateOne(
        { _id: row._id },
        { $set: { delivering: { by: 'another', until: new Date(Date.now() + 60_000) } } },
      )
    await deliver(row.deviceId)
    expect(bench.api.server.machineState(row.machineId)).toBe('running')
    expect((await bench.machines.find(row._id))?.delivering?.by).toBe('another')
    await sweepCloudWork(bench.deps)
    expect(bench.api.server.machineState(row.machineId)).toBe('running')
  })

  test('a package still being written is never dropped by another, nor ready once deleted', async () => {
    const bytes = Buffer.from('the same package')
    const packed = { size: bytes.length, sha256: sha256Hex(bytes) }
    const slowly = () => {
      const gate = Promise.withResolvers<undefined>()
      const body = new ReadableStream<Uint8Array>({
        start: async (out) => {
          await gate.promise
          out.enqueue(bytes)
          out.close()
        },
      })

      return { body, go: () => gate.resolve(undefined) }
    }
    const recorded = async (count: number) => {
      while ((await keptWork().countDocuments({ workId: work.workId })) < count) await Bun.sleep(5)
    }
    const first = slowly()
    const keeping = keepFiles(work, packed, first.body, new Date())

    await recorded(1)
    await keepFiles(work, packed, new Blob([bytes]).stream(), new Date())
    first.go()
    await keeping
    expect(await isKept(work, packed.sha256)).toBe(true)

    await dropKept(work)
    const second = slowly()
    const late = keepFiles(work, packed, second.body, new Date()).then(
      () => 'kept',
      () => 'refused',
    )

    await recorded(1)
    await dropKept(work)
    second.go()
    expect(await late).toBe('refused')
    expect(await keptFiles(work)).toBeNull()
  })

  test('deleting the computer, or its Agent once no Task is left, deletes the files kept', async () => {
    const delivered = async () => {
      bench.delivered.clear()
      const row = await start()

      await deliver(row.deviceId)
      expect(await keptFiles(work)).not.toBeNull()
    }

    await delivered()
    await endCloudWork({ ...work, userId: 'other' }, bench.deps)
    expect(await keptFiles(work)).not.toBeNull()
    await endCloudWork(work, bench.deps)
    expect(await keptFiles(work)).toBeNull()

    await delivered()
    await dropLeftKept(bench.deps)
    expect(await keptFiles(work)).not.toBeNull()
    await botDeletions().insertOne({
      _id: work.workId,
      teamId: team,
      userId: 'person',
      sessionIds: [work.workId],
    } as BotDeletion)
    const task = { sessionId: randomUUID(), teamId: team, userId: 'person' }
    const runtimeId = cloudWorkRuntime(work)

    await agentConversations().insertOne({ ...task, runtimeId } as AgentConversation)
    await dropLeftKept(bench.deps)
    expect(await keptFiles(work)).not.toBeNull()
    await agentConversations().deleteOne({ sessionId: task.sessionId })
    await dropLeftKept(bench.deps)
    expect(await keptFiles(work)).toBeNull()
    expect(await keptWork().countDocuments({ workId: work.workId })).toBe(0)
  })

  test.each(['before', 'after'])(
    'a Task moved away %s the delivery, then archived, still holds the files of a deleted Agent',
    async (when) => {
      const row = await start()
      const sessionId = randomUUID()
      const sessions = agentConversations()
      const moveAway = async () => {
        const task = (await sessions.findOne({ sessionId }))!
        const id = localRuntimeId({ userId: 'person', deviceId: randomUUID(), provider: 'pi' })
        const { update } = runtimeMoveUpdate({
          latest: task,
          conversation: task,
          target: { id, label: 'Mac', provider: 'pi' },
          userId: 'person',
          provider: 'pi',
        })

        await sessions.updateOne({ sessionId }, update)
      }

      await sessions.insertOne({
        sessionId,
        teamId: team,
        userId: 'person',
        runtimeId: cloudWorkRuntime(work),
        title: 'Task',
      } as AgentConversation)
      if (when === 'before') await moveAway()
      await deliver(row.deviceId)
      if (when === 'after') await moveAway()
      await botDeletions().insertOne({
        _id: work.workId,
        teamId: team,
        userId: 'person',
        sessionIds: [work.workId],
      } as BotDeletion)
      // Archived, what it left on the old computer may be cleared at any time.
      await sessions.updateOne(
        { sessionId },
        { $set: { archivedAt: new Date(), archiveHomePendingEpochs: [] } },
      )
      await dropLeftKept(bench.deps)
      expect(await keptFiles(work)).not.toBeNull()
      // The next package remembers it too.
      await deliver((await start()).deviceId)
      await dropLeftKept(bench.deps)
      expect(await keptFiles(work)).not.toBeNull()

      await sessions.deleteOne({ sessionId })
      await dropLeftKept(bench.deps)
      expect(await keptFiles(work)).toBeNull()
    },
  )

  test('delivered, but its sessions cannot be ended: it stays, and goes the next time', async () => {
    const row = await start()
    const { endSessions } = bench.deps

    put(row.machineId, `${WORKSPACE}/only.txt`, 'mine')
    bench.deps.endSessions = () => Promise.reject(new Error('unavailable'))
    await deliver(row.deviceId)
    bench.deps.endSessions = endSessions
    expect(bench.api.sandboxes.has(row.machineId)).toBe(true)
    expect((await bench.machines.find(row._id))?.endingAt).toBeUndefined()
    await sweepCloudWork(bench.deps)
    expect(bench.api.sandboxes.size).toBe(0)
    bench.delivered.clear()
    expect(at((await start()).machineId, `${WORKSPACE}/only.txt`)).toBe('mine')
  })

  const DAY = 24 * 60
  const idle = async () => {
    bench.pass(11)
    await sweepCloudWork(bench.deps)
  }
  const state = (machineId: string) => bench.api.server.machineState(machineId)
  const copies = () => keptWork().countDocuments({ workId: work.workId, ready: true })

  /** Asleep with its files kept and its person told, which is a day before it goes. */
  const told = async () => {
    await idle()
    bench.pass(13 * DAY)
    await sweepCloudWork(bench.deps)
    expect(bench.kinds).toEqual(['idle'])
  }

  test('asleep with its files kept, its person is told on day 13; it goes on day 14, and the next one starts with them', async () => {
    const row = await start()

    put(row.machineId, `${WORKSPACE}/draft.txt`, 'half')
    await idle()
    expect(state(row.machineId)).toBe('paused')
    expect(await copies()).toBe(1)
    bench.pass(12.5 * DAY)
    await sweepCloudWork(bench.deps)
    expect(bench.told).toEqual([])
    bench.pass(0.5 * DAY)
    await sweepCloudWork(bench.deps)
    await sweepCloudWork(bench.deps)
    expect(bench.kinds).toEqual(['idle'])
    bench.pass(DAY - 5)
    await sweepCloudWork(bench.deps)
    expect(state(row.machineId)).toBe('paused')
    bench.pass(10)
    await sweepCloudWork(bench.deps)
    expect(bench.api.sandboxes.size).toBe(0)
    expect(bench.kinds).toEqual(['idle'])
    expect(at((await start()).machineId, `${WORKSPACE}/draft.txt`)).toBe('half')
  })

  test('its person cannot be told: nothing goes, and once told it has a whole day', async () => {
    const row = await start()
    const { tellEnding } = bench.deps

    bench.deps.tellEnding = () => Promise.reject(new Error('down'))
    await idle()
    for (let days = 0; days < 30; days += 1) {
      bench.pass(DAY)
      await sweepCloudWork(bench.deps)
    }
    expect(state(row.machineId)).toBe('paused')
    bench.deps.tellEnding = tellEnding
    await sweepCloudWork(bench.deps)
    bench.pass(DAY - 5)
    await sweepCloudWork(bench.deps)
    expect(state(row.machineId)).toBe('paused')
    bench.pass(10)
    await sweepCloudWork(bench.deps)
    expect(bench.api.sandboxes.size).toBe(0)
  })

  test('told, but the notice could not be recorded: nothing goes', async () => {
    const row = await start()

    bench.machines.setNotice = () => Promise.reject(new Error('unavailable'))
    await idle()
    for (let days = 0; days < 30; days += 1) {
      bench.pass(DAY)
      await sweepCloudWork(bench.deps)
    }
    expect(state(row.machineId)).toBe('paused')
  })

  test('used again after the notice, it stays past that day and is told anew', async () => {
    const row = await start()

    await told()
    await start()
    put(row.machineId, `${WORKSPACE}/new.txt`, 'new')
    // What was said could not be taken back as it was on.
    const { clearTold } = bench.machines

    bench.machines.clearTold = () => Promise.reject(new Error('unavailable'))
    await idle()
    bench.pass(2 * DAY)
    await sweepCloudWork(bench.deps)
    expect(state(row.machineId)).toBe('paused')
    expect(bench.kinds).toEqual(['idle'])
    bench.machines.clearTold = clearTold
    bench.pass(11 * DAY)
    await sweepCloudWork(bench.deps)
    expect(bench.kinds).toEqual(['idle', 'idle'])
    expect(state(row.machineId)).toBe('paused')
  })

  test.each(['it was on again and lost', 'the package is gone', 'it ran unseen'])(
    'kept once, but %s: nothing goes',
    async (why) => {
      const row = await start()

      await idle()
      if (why.startsWith('the')) await dropKept(work)
      else if (why.endsWith('unseen')) {
        Object.assign(bench.api.sandboxes.get(row.machineId)!, { state: 'ready' })
        await sweepCloudWork(bench.deps)
      } else {
        await start()
        put(row.machineId, `${WORKSPACE}/later.txt`, 'mine')
        bench.providerStops(row.machineId)
      }
      await sweepCloudWork(bench.deps)
      for (let days = 0; days < 30; days += 1) {
        bench.pass(DAY)
        await sweepCloudWork(bench.deps)
      }
      expect(bench.api.sandboxes.has(row.machineId)).toBe(true)
      expect(bench.told).toEqual([work.workId])
    },
  )

  test('with its hours running out, it stops in time to keep its files', async () => {
    bench.limits.set(team, { ...LIMITS, teamSeconds: 40 * 60 })
    const row = await start()

    put(row.machineId, `${WORKSPACE}/half.txt`, 'half')
    bench.working.add(row.deviceId)
    for (let minutes = 0; minutes < 34; minutes += 1) {
      bench.pass(1)
      await sweepCloudWork(bench.deps)
    }
    expect(state(row.machineId)).toBe('running')
    bench.pass(2)
    await sweepCloudWork(bench.deps)
    expect(state(row.machineId)).toBe('paused')
    expect(await copies()).toBe(1)
  })

  test.each(['idle', 'delivered'])(
    'a program that writes after the copy (%s): what it wrote is kept too, or nothing goes',
    async (how) => {
      for (const often of [1, 9]) {
        work = { ...work, workId: `work-${randomUUID()}` }
        const row = await start()
        let writes = 0

        during = (command: string) => {
          bench.pass(0.01)
          if (!command.includes('--upload-file') || writes >= often) return
          writes += 1
          put(row.machineId, `${WORKSPACE}/log.txt`, String(writes))
        }
        await (how === 'idle' ? idle() : deliver(row.deviceId))
        during = () => undefined
        if (often === 9) {
          expect(state(row.machineId)).toBe('paused')
          expect((await bench.machines.find(row._id))?.unkept).toBeDefined()
          bench.pass(30 * DAY)
          await sweepCloudWork(bench.deps)
          expect(bench.api.sandboxes.has(row.machineId)).toBe(true)
        } else {
          bench.pass(15 * DAY)
          await sweepCloudWork(bench.deps)
          bench.pass(DAY)
          await sweepCloudWork(bench.deps)
          expect(bench.api.sandboxes.has(row.machineId)).toBe(false)
          bench.delivered.clear()
          const next = await start()

          expect(at(next.machineId, `${WORKSPACE}/log.txt`)).toBe('1')
        }
        bench.delivered.clear()
      }
    },
  )

  test('a copy cut short never takes the place of the one before, nor lets the machine go', async () => {
    const row = await start()

    put(row.machineId, `${WORKSPACE}/a.txt`, 'one')
    await idle()
    await start()
    put(row.machineId, `${WORKSPACE}/a.txt`, 'two')
    broken = 'store'
    await idle()
    broken = ''
    expect(state(row.machineId)).toBe('paused')
    expect(await copies()).toBe(1)
    bench.pass(30 * DAY)
    await sweepCloudWork(bench.deps)
    expect(bench.api.sandboxes.has(row.machineId)).toBe(true)
    expect(at(row.machineId, `${WORKSPACE}/a.txt`)).toBe('two')
  })

  test('as a request ends its files are copied once, and that alone never lets the machine go', async () => {
    const row = await start()
    let copied = 0

    during = (command: string) => {
      if (command.includes('--create')) copied += 1
      if (command.includes('--create')) expect(command).not.toContain('systemctl')
    }
    put(row.machineId, `${WORKSPACE}/a.txt`, 'one')
    bench.pass(1)
    bench.online.set(`person/${row.deviceId}`, bench.now().getTime())
    bench.pass(1)
    await sweepCloudWork(bench.deps)
    await sweepCloudWork(bench.deps)
    expect(copied).toBe(1)
    expect(await copies()).toBe(1)
    expect(state(row.machineId)).toBe('running')
    during = () => undefined
    bench.providerStops(row.machineId)
    await sweepCloudWork(bench.deps)
    bench.pass(30 * DAY)
    await sweepCloudWork(bench.deps)
    expect(bench.api.sandboxes.has(row.machineId)).toBe(true)
  })

  test.each(['lost', 'changed', 'kept elsewhere now', 'not reached now'])(
    'the package is %s in the place it was kept: the machine stays',
    async (how) => {
      const row = await start()

      put(row.machineId, `${WORKSPACE}/a.txt`, 'mine')
      await idle()
      const place = config.mexericaCloudWork.files as { dir: string }
      const kept = (await keptWork().findOne({ workId: work.workId }))!
      const file = join(place.dir, `mexerica/v1/cloud-work/kept/${kept._id}/files`)
      const bytes = readFileSync(file)

      if (how === 'lost') rmSync(file)
      else if (how === 'changed') writeFileSync(file, Buffer.from(bytes).fill(0, 20, 21))
      else
        Object.assign(config.mexericaCloudWork, {
          files: how.startsWith('not') ? undefined : { dir: join(root, 'kept', randomUUID()) },
        })
      bench.pass(15 * DAY)
      await sweepCloudWork(bench.deps)
      bench.pass(DAY)
      await sweepCloudWork(bench.deps)
      await sweepCloudWork(bench.deps)
      await sweepCloudWork(bench.deps)
      expect(bench.api.sandboxes.has(row.machineId)).toBe(true)
      expect(at(row.machineId, `${WORKSPACE}/a.txt`)).toBe('mine')
      if (!how.startsWith('not')) return expect(bench.kinds).toEqual(['idle', 'unkept'])
      // Only out of reach: nothing more is said, and it goes once the place answers.
      expect(bench.kinds).toEqual(['idle'])
      Object.assign(config.mexericaCloudWork, { files: place })
      await sweepCloudWork(bench.deps)
      expect(bench.api.sandboxes.size).toBe(0)
    },
  )

  test('the work is deleted as its files are copied: none of them stays', async () => {
    const row = await start()

    bench.pass(1)
    bench.online.set(`person/${row.deviceId}`, bench.now().getTime())
    const { openStage } = bench.deps

    bench.deps.openStage = async (...args) => {
      const stage = await openStage(...args)

      return {
        ...stage,
        read: async () => {
          const body = await stage.read()

          await endCloudWork(work, bench.deps)

          return body
        },
      }
    }
    await sweepCloudWork(bench.deps)
    expect(bench.api.sandboxes.size).toBe(0)
    expect(await keptWork().countDocuments({ workId: work.workId })).toBe(0)
  })

  test('used and lost just as it was about to go: it stays', async () => {
    const row = await start()

    await idle()
    bench.pass(15 * DAY)
    await sweepCloudWork(bench.deps)
    bench.pass(DAY)
    const { claimDelivery } = bench.machines

    bench.machines.claimDelivery = async (...args) => {
      await start()
      put(row.machineId, `${WORKSPACE}/new.txt`, 'new')
      bench.pass(1)
      bench.providerStops(row.machineId)
      await closeSpan((await openSpanOf(row._id))!._id, bench.now())

      return claimDelivery(...args)
    }
    await sweepCloudWork(bench.deps)
    expect(bench.api.sandboxes.has(row.machineId)).toBe(true)
  })

  test('two servers, one keeping its files as the other would delete it: nothing is lost', async () => {
    const row = await start()

    await idle()
    bench.pass(15 * DAY)
    await start()
    put(row.machineId, `${WORKSPACE}/new.txt`, 'new')
    bench.pass(11)
    await Promise.all([sweepCloudWork(bench.deps), sweepCloudWork(bench.deps)])
    expect(bench.api.sandboxes.has(row.machineId)).toBe(true)
    expect(at(row.machineId, `${WORKSPACE}/new.txt`)).toBe('new')
    expect(await copies()).toBe(1)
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
