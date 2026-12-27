import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import {
  appendFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'

import { Decrypter } from 'age-encryption'
import { pack } from 'tar-stream'

import { unpackTeam } from './archive'
import { backupTeam, exportTeam, pastRetention } from './backup'
import { artifactKey } from './ports'
import { simulation } from './recovery-test-support'
import { proveReentry } from './reentry'
import { restoreTeam } from './restore'
import { teamFiles } from './scope'

const KEPT = {
  'notes/plan.md': 'team A plan',
  'data.bin': 'x'.repeat(200_000),
  'empty.txt': '',
  '.claude/skills/own/SKILL.md': 'a skill',
  '.claude/CLAUDE.md': 'memory',
  '.git/HEAD': 'ref: refs/heads/main',
}
const LEFT_OUT = [
  '.env',
  '.env.local',
  '.netrc',
  '.ssh/id_ed25519',
  '.config/gh/hosts.yml',
  '.claude/.credentials.json',
  '.claude/settings.local.json',
  '.claude/projects/s.jsonl',
  '.codex/auth.json',
  '.codex/sessions/1.jsonl',
  '.git/config',
  '.git/modules/lib/config',
  '.pgpass',
  '.cache/blob',
  'sessions/previous.json',
  'machine.key',
  'device-credential.json',
  'node_modules/p/index.js',
  'server.pem',
]
const SECRET = 'SYNTHETIC-SECRET'
const TAR = '/usr/bin/tar'
const GIT = '/usr/bin/git'
const sorted = (list: string[]) => list.toSorted((a, b) => a.localeCompare(b))
const imageVersion = 'test-image-1'
const old = { machineId: 'machine-1', generation: 1 }
const next = { machineId: 'machine-2', generation: 1 }

let dir: string
let sim: Awaited<ReturnType<typeof simulation>>
let source: string

async function write(root: string, path: string, content: string) {
  await mkdir(dirname(join(root, path)), { recursive: true })
  await writeFile(join(root, path), content)
}

const copy = () =>
  backupTeam({ teamId: 'team-a', source: old, root: source, imageVersion }, sim.ports)

const restore = (over: Partial<Parameters<typeof restoreTeam>[0]> & { artifactId: string }) =>
  restoreTeam(
    {
      userId: 'ana',
      teamId: 'team-a',
      restoreId: 'restore-1',
      target: next,
      destination: join(dir, 'destination'),
      ...over,
    },
    sim.ports,
  )

const nothingAt = async (path: string) => expect(await readdir(path).catch(() => [])).toEqual([])

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recovery-'))
})
afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function fresh() {
  await rm(dir, { recursive: true, force: true })
  source = join(dir, 'source')
  sim = await simulation(join(dir, 'storage'))
  sim.bindings.set('team-a', old)
  for (const [path, content] of Object.entries(KEPT)) await write(source, path, content)
  for (const path of LEFT_OUT) await write(source, path, SECRET)
  await symlink(join(dir, 'outside-file'), join(source, 'outside'))
}

describe('copy', () => {
  test('holds the team files only, sealed for that team', async () => {
    await fresh()
    const entry = await copy()
    const sealed = await readFile(join(dir, 'storage', artifactKey('team-a', entry.artifactId)))

    expect(sealed.subarray(0, 21).toString()).toBe('age-encryption.org/v1')
    expect(sealed.includes('team A plan')).toBe(false)
    const other = new Decrypter()

    other.addIdentity(sim.identities.get('team-b')!)
    await expect(other.decrypt(sealed)).rejects.toThrow()
    const own = new Decrypter()

    own.addIdentity(sim.identities.get('team-a')!)
    const open = join(dir, 'open')

    await mkdir(open)
    const manifest = await unpackTeam(Readable.from([Buffer.from(await own.decrypt(sealed))]), open)

    expect(sorted(manifest.files.map((f) => f.path))).toEqual(sorted(Object.keys(KEPT)))
    expect(sorted((await teamFiles(open)).files)).toEqual(sorted(Object.keys(KEPT)))
    for (const file of manifest.files)
      expect(await readFile(join(open, file.path), 'utf8')).not.toContain(SECRET)
    expect(manifest.excluded).toContain('outside')
  })

  test('a copy that fails midway leaves nothing stored or catalogued', async () => {
    await fresh()
    await rm(source, { recursive: true })
    await expect(copy()).rejects.toThrow('ENOENT')
    expect(sim.catalog).toEqual([])
    expect(await readdir(join(dir, 'storage', 'teams', 'team-a')).catch(() => [])).toEqual([])
  })

  test('storage that refuses fails the copy without hanging', async () => {
    await fresh()
    sim.ports.storage.put = async () => {
      throw new Error('refused')
    }
    await expect(copy()).rejects.toThrow()
    expect(sim.catalog).toEqual([])
  })

  test('a replaced install cannot add a copy', async () => {
    await fresh()
    sim.bindings.set('team-a', next)
    await expect(copy()).rejects.toThrow('stale_generation')
    expect(sim.catalog).toEqual([])
  })

  test('the export opens with the system tar, for the team administrator only', async () => {
    await fresh()
    const input = { teamId: 'team-a', root: source, imageVersion }

    await expect(exportTeam({ ...input, userId: 'bia' }, sim.ports)).rejects.toThrow('forbidden')
    await expect(
      exportTeam({ ...input, userId: 'bia', teamId: 'team-b' }, sim.ports),
    ).rejects.toThrow('forbidden')
    const file = join(dir, 'export.tar.gz')

    await pipeline(
      await exportTeam({ ...input, userId: 'ana' }, sim.ports),
      createWriteStream(file),
    )
    const listed = execFileSync(TAR, ['-tzf', file]).toString().trim().split('\n')

    expect(sorted(listed.filter((p) => !p.endsWith('/')))).toEqual(
      sorted([...Object.keys(KEPT).map((p) => `files/${p}`), 'manifest.json']),
    )
  })
})

describe('restore', () => {
  test('fills another computer once and rotates its identity once', async () => {
    await fresh()
    const { artifactId } = await copy()
    const destination = join(dir, 'destination')

    expect((await restore({ artifactId })).step).toBe('ready')
    for (const [path, content] of Object.entries(KEPT))
      expect(await readFile(join(destination, path), 'utf8')).toBe(content)
    expect(sorted((await teamFiles(destination)).files)).toEqual(sorted(Object.keys(KEPT)))
    expect(sim.fenced).toEqual([old])
    expect(await readdir(destination)).not.toContain('sessions')
    expect(sim.bindings.get('team-a')).toEqual(next)

    await appendFile(join(destination, 'notes/plan.md'), ', newer work')
    expect((await restore({ artifactId })).step).toBe('ready')
    expect(await readFile(join(destination, 'notes/plan.md'), 'utf8')).toContain('newer work')
    expect(sim.rotations).toEqual(['restore-1'])
    await expect(copy()).rejects.toThrow('stale_generation')
    expect((await readdir(dir)).filter((n) => n.includes('.restoring-'))).toEqual([])
  })

  test('keeps a git repository usable and survives a killed earlier try', async () => {
    await fresh()
    await rm(join(source, '.git'), { recursive: true })
    execFileSync(GIT, ['init', '--quiet', source])
    const { artifactId } = await copy()
    const destination = join(dir, 'destination')

    await write(`${destination}.restoring-restore-1`, 'files/empty.txt', 'half')
    expect((await restore({ artifactId })).step).toBe('ready')
    expect(await readFile(`${destination}.restoring-restore-1/files/empty.txt`, 'utf8')).toBe(
      'half',
    )
    execFileSync(GIT, ['-C', destination, 'status'])
    expect(await readFile(join(destination, 'empty.txt'), 'utf8')).toBe('')
  })

  test('resumes after failing between the files and the new identity', async () => {
    await fresh()
    const { artifactId } = await copy()
    const rotate = sim.ports.rotateIdentity

    sim.ports.rotateIdentity = async () => {
      throw new Error('lost')
    }
    await expect(restore({ artifactId })).rejects.toThrow('lost')
    sim.ports.rotateIdentity = rotate
    const destination = join(dir, 'destination')
    const unmounted = join(dir, 'unmounted')

    await rename(destination, unmounted)
    await expect(restore({ artifactId })).rejects.toThrow('restore_conflict')
    expect(sim.rotations).toEqual([])
    await rename(unmounted, destination)
    expect((await restore({ artifactId })).step).toBe('ready')
    expect(sim.rotations).toEqual(['restore-1'])
  })

  test('writes nothing while the old install is not confirmed stopped', async () => {
    await fresh()
    const { artifactId } = await copy()

    sim.state.stops = false
    await expect(restore({ artifactId })).rejects.toThrow('old_generation_running')
    await nothingAt(join(dir, 'destination'))
    expect(sim.rotations).toEqual([])
    expect(sim.bindings.get('team-a')).toEqual(old)
  })

  test('needs outside proof of that very destination', async () => {
    await fresh()
    const { artifactId } = await copy()

    await expect(restore({ artifactId, destination: join(dir, 'elsewhere') })).rejects.toThrow(
      'destination_unproven',
    )
    for (const target of [
      { machineId: 'machine-9', generation: 1 },
      { machineId: 'machine-2', generation: 2 },
    ])
      await expect(restore({ artifactId, target })).rejects.toThrow('destination_unproven')
    await nothingAt(join(dir, 'destination'))
    expect(sim.fenced).toEqual([])
    expect(sim.rotations).toEqual([])
  })

  test('gives another team nothing', async () => {
    await fresh()
    const { artifactId } = await copy()

    sim.bindings.set('team-b', { machineId: 'machine-3', generation: 1 })
    await expect(restore({ artifactId, userId: 'bia' })).rejects.toThrow('forbidden')
    await expect(restore({ artifactId, userId: 'bia', teamId: 'team-b' })).rejects.toThrow(
      'not_found',
    )
    await expect(restore({ artifactId, teamId: '../team-a' })).rejects.toThrow('invalid_id')
    await nothingAt(join(dir, 'destination'))
    expect(sim.fenced).toEqual([])
  })

  test('refuses a changed or truncated copy and leaves the destination empty', async () => {
    await fresh()
    const { artifactId } = await copy()
    const path = join(dir, 'storage', artifactKey('team-a', artifactId))
    const good = await readFile(path)
    const flipped = Buffer.from(good)

    flipped[flipped.length - 5]! ^= 1
    for (const bad of [flipped, good.subarray(0, good.length - 100)]) {
      await writeFile(path, bad)
      await expect(restore({ artifactId })).rejects.toThrow('artifact_damaged')
      await nothingAt(join(dir, 'destination'))
    }
    expect(sim.rotations).toEqual([])
  })

  test('never writes over existing files', async () => {
    await fresh()
    const { artifactId } = await copy()

    await write(join(dir, 'destination'), 'theirs.txt', 'keep')
    await expect(restore({ artifactId })).rejects.toThrow('destination_not_empty')
    expect(await readdir(join(dir, 'destination'))).toEqual(['theirs.txt'])
  })

  test('refuses an archive entry that leaves the folder', async () => {
    await fresh()
    const tar = pack()

    tar.entry({ name: 'files/../escaped' }, 'x')
    tar.finalize()
    const into = join(dir, 'into')

    await mkdir(into)
    await expect(unpackTeam(tar.pipe(createGzip()), into)).rejects.toThrow()
    expect(await readdir(dir)).not.toContain('escaped')
  })
})

test('a reinstalled computer reaches the second team with nothing of the first', async () => {
  await fresh()
  const { artifactId } = await copy()
  const folders = [source, join(dir, 'agent-home')]
  const reentry = () =>
    proveReentry({ previousTeamId: 'team-a', previous: old, folders }, sim.ports)

  await expect(reentry()).rejects.toThrow('not_clean')
  await restore({ artifactId })
  await expect(reentry()).rejects.toThrow('not_clean')
  sim.reinstalls.set('machine-1', 2)
  await expect(reentry()).rejects.toThrow('not_clean')
  // Stands for the provider's reinstall, on a synthetic folder of this test.
  await rm(source, { recursive: true })
  await expect(reentry()).rejects.toThrow('not_clean')
  await mkdir(source)
  await write(join(dir, 'agent-home'), 'session.json', SECRET)
  await expect(reentry()).rejects.toThrow('not_clean')
  await rm(join(dir, 'agent-home', 'session.json'))
  const clean = await reentry()

  expect(clean).toEqual({ machineId: 'machine-1', generation: 2 })
  sim.bindings.set('team-b', clean)
  await nothingAt(source)
  await expect(
    restore({ artifactId, userId: 'bia', teamId: 'team-b', destination: source }),
  ).rejects.toThrow('not_found')
  await expect(copy()).rejects.toThrow('stale_generation')
  await nothingAt(source)
})

test('retention only lists, by the configured period, and keeps the newest', async () => {
  await fresh()
  const at = (day: number) =>
    backupTeam(
      { teamId: 'team-a', source: old, root: source, imageVersion },
      sim.ports,
      new Date(Date.UTC(2026, 0, day)),
    )
  const first = await at(1)

  await at(2)
  const later = new Date(Date.UTC(2026, 5, 1))

  expect(pastRetention(sim.catalog, 7, later)).toEqual([first])
  expect(pastRetention(sim.catalog, 365, later)).toEqual([])
  expect(() => pastRetention(sim.catalog, 0, later)).toThrow()
  expect(sim.catalog).toHaveLength(2)
})
