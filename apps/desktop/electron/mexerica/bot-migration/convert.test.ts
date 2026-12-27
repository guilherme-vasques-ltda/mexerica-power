// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { convertMigration } from './convert.ts'
import { writeMigrationZip } from './zip.ts'

const bot = { key: 'writer', name: 'Writer' }
const transfer = 'openbot-transfer.json'
const migrator = 'openbot-import.json'
const native = 'manifest.json'
const source = { app: 'grok-bot', exportedAt: '2026-10-01T09:00:00Z' }
const bundle = { format: 'nuphos-bot-bundle', version: 1, source: { application: 'grok-bot' } }
const instance = { format: 'openbot-instance-transfer', version: 1, source: { appVersion: '1' } }
const grok = { format: 'openbot-agent-import', version: 1, source }
const routine = { name: 'Report', instruction: 'Check', timezone: 'Europe/Warsaw', active: true }
const channel = { key: 'review', name: 'Review', members: ['writer'], lead: 'writer' }
const folder = 'agents/writer/workspace'
const skill = 'agents/writer/skills/report'
const markdown = '---\ndescription: >\n  Makes a report\n---\nA'
const bytes = (value: string) => new TextEncoder().encode(value)
const png = Buffer.from('89504e470d0a1a0a0000000d494844520000000100000001', 'hex')

function archive(name: string, root: object, assets: Record<string, string | Uint8Array> = {}) {
  const paths = new Map<string, Uint8Array>([[name, bytes(JSON.stringify(root))]])

  for (const [path, body] of Object.entries(assets))
    paths.set(path, typeof body === 'string' ? bytes(body) : body)

  return paths
}

function read(input: Map<string, Uint8Array>) {
  const result = convertMigration(input)

  assert.ok(result)
  const [first] = result.manifest.bots

  assert.ok(first)

  return { ...result, first }
}

test('reordering OpenBot ZIP entries preserves the receipt, but changing a file does not', () => {
  const root = { ...instance, agents: [{ ...bot, files: folder }] }
  const a = `${folder}/a.md`
  const b = `${folder}/b.md`
  const upload = (assets: Record<string, string>) => {
    const { manifest, files } = read(archive(transfer, root, assets))

    return writeMigrationZip(manifest, files)
  }

  const first = upload({ [a]: 'one', [b]: 'two' })

  assert.deepEqual(first, upload({ [b]: 'two', [a]: 'one' }))
  assert.notDeepEqual(first, upload({ [a]: 'changed', [b]: 'two' }))
  assert.notDeepEqual(first, upload({ [a]: 'one' }))
})

test('Grok Migrator portraits are identified by bytes, not the example PNG filename', () => {
  const avatar = 'agents/writer/avatar.png'
  const root = { ...grok, agents: [{ ...bot, avatar }] }

  for (const photo of [Buffer.from('ffd8ffe0', 'hex'), Buffer.from('RIFF\0\0\0\0WEBPVP8 ')]) {
    const { first, manifest, files } = read(archive(migrator, root, { [avatar]: photo }))

    assert.equal(first.avatar, avatar)
    assert.deepEqual(files.get(avatar), photo)
    assert.doesNotThrow(() => writeMigrationZip(manifest, files))
  }
})

test('OpenBot preserves private facts, declared workspace, PNG, skill tree and only service names', () => {
  const avatar = 'agents/writer/avatar.png'
  const history = 'agents/writer/history'
  const agent = {
    ...bot,
    avatar,
    description: 'Brief',
    files: folder,
    history,
    provider: 'unlisted',
    model: 'model-1',
    notifications: true,
    skills: [],
    moreSkills: [skill],
    memories: [{ text: 'Local fact', inclusion: 'essential' }, { text: 'Local fact' }],
    archivedMemories: [{ text: 'unlisted' }],
    routines: [
      {
        ...routine,
        instruction: 'Check imported/read.md',
        schedule: { kind: 'daily', time: '09:00' },
      },
    ],
  }
  const settings = {
    mcpServers: [
      { name: 'Drive', url: 'unlisted', args: ['unlisted'], headers: { test: 'unlisted' } },
      { name: 'drive' },
      { name: 'https://unlisted.invalid' },
      { name: 'Bearer unlisted' },
    ],
  }
  const root = { ...instance, settings, agents: [agent], sharedSkills: [{ path: 'shared/report' }] }
  const assets = {
    [avatar]: png,
    [`${folder}/read.md`]: 'Body',
    [`${folder}/AGENTS.md`]: 'Check /workspace/read.md',
    [`${skill}/SKILL.md`]: markdown,
    [`${skill}/docs/guide.md`]: 'Guide',
  }
  const { manifest, notes, files, first } = read(
    archive(transfer, root, {
      ...assets,
      [`${history}/log.json`]: 'unlisted',
      'shared/report/SKILL.md': markdown,
    }),
  )

  assert.deepEqual(manifest.source, { application: 'mexerica-migration', origin: 'openbot' })
  assert.deepEqual(manifest.connections, ['Drive'])
  assert.deepEqual(first.memories, ['Local fact'])
  assert.deepEqual(first.skills, [{ key: 'report', directory: skill }])
  assert.equal(first.avatar, avatar)
  assert.equal(first.modelHint, 'model-1')
  assert.equal(first.instructions, 'Check {{file:read.md}}')
  assert.equal(first.schedules[0]?.prompt, first.instructions)
  assert.deepEqual(new Set(files.keys()), new Set(Object.keys(assets)))
  assert.doesNotMatch(JSON.stringify({ manifest, notes }), /unlisted/u)
  for (const name of ['conflict', 'shared', 'duplicate', 'archived', 'history'])
    assert.ok(notes.some((note) => note.name === name))
})

test('Grok via Migrator recovers full instructions and remaps only complete groups', () => {
  const files = 'agents/writer/files'
  const peer = { key: 'QA_A', name: 'Reviewer' }
  const agents = [{ ...bot, files, memories: ['Local fact'] }, peer]
  const channels = [
    { ...channel, lead: peer.key, members: [peer.key, bot.key], memories: ['private'] },
    { ...channel, members: [bot.key, 'missing'] },
    { ...channel, lead: peer.key },
    { ...channel, members: [bot.key, bot.key] },
    { ...channel, members: [] },
  ]
  const { manifest, first, notes } = read(
    archive(
      migrator,
      { ...grok, agents, channels },
      {
        [`${files}/INSTRUCTIONS.md`]: 'Full text',
        [`${files}/EVENT-TASKS.md`]: 'On delivery',
      },
    ),
  )

  assert.equal(manifest.source.origin, 'grok-bot')
  assert.equal(manifest.source.exportedAt, source.exportedAt)
  assert.equal(first.instructions, 'Full text')
  assert.equal(first.manualTasks[0]?.prompt, 'On delivery')
  assert.equal(manifest.bots.length, 2)
  assert.equal(manifest.chats.length, 1)
  assert.deepEqual(manifest.chats[0]?.memories, [])
  assert.deepEqual(manifest.chats[0]?.members, [manifest.bots[1]?.key, first.key])
  assert.equal(manifest.chats[0]?.lead, manifest.bots[1]?.key)
  assert.doesNotMatch(JSON.stringify({ manifest, notes }), /private/u)
  assert.equal(notes.find((note) => note.name === 'missing-member')?.count, 4)
  assert.equal(notes.find((note) => note.name === 'group-memory')?.count, 1)
})

test('native Grok keeps explicit assets and cron, discards raw reasons and event configuration', () => {
  const task = { name: 'Read', prompt: 'Read data', timeZone: 'UTC', requestedEnabled: true }
  const schedules = [
    { ...task, key: 'read', schedule: { kind: 'cron', expression: '0 12 * * MON' } },
    { ...task, schedule: { kind: 'interval', seconds: 2700 } },
    { ...task, schedule: { kind: 'event', config: { filter: 'unlisted' } } },
    { ...task, schedule: { kind: 'cron', expression: '0 0 0 * * *' } },
    { ...task, schedule: { kind: 'cron', expression: 'H * * * *' } },
  ]
  const bots = [
    {
      ...bot,
      schedules,
      greeting: 'unlisted',
      manualTasks: [{ ...task, reason: 'unlisted' }],
      files: [{ path: 'data.txt', destination: 'subdir/file.txt' }],
    },
  ]
  const root = { ...bundle, bots, chats: [{ ...channel, memories: ['unlisted'] }] }
  const { manifest, files, notes, first } = read(
    archive(native, root, { 'data.txt': 'data', 'unused.txt': 'skip' }),
  )

  assert.deepEqual([...files.keys()], ['data.txt'])
  assert.equal(first.schedules.length, 1)
  assert.equal(first.schedules[0]?.requestedEnabled, false)
  assert.equal(first.schedules[0]?.schedule.expression, '0 12 * * MON')
  assert.equal(first.manualTasks.length, 5)
  assert.match(first.manualTasks[0]?.reason ?? '', /2700s/u)
  assert.doesNotMatch(JSON.stringify({ manifest, notes }), /unlisted/u)
})

test('only exact recurrences get a cron. Keep safe details on all other tasks', () => {
  const schedules = [
    { kind: 'hourly', minute: 4 },
    { kind: 'daily', time: '00:00' },
    { kind: 'weekdays', time: '08:30' },
    { kind: 'weekly', time: '18:15', weekday: 0 },
    { kind: 'monthly', time: '23:59', day: 31 },
    { kind: 'interval', amount: 45, unit: 'minutes', startsAt: source.exportedAt },
    { kind: 'once', time: '08:30', date: '2026-10-01' },
    { kind: 'weekly', time: '25:30', weekday: '0' },
    { kind: 'daily', time: '11:10', extra: 'unlisted' },
  ]
  const daily = { ...routine, schedule: schedules[1] }
  const routines = [
    ...schedules.map((schedule) => ({ ...routine, schedule })),
    { ...daily, endsAt: source.exportedAt },
    { ...daily, timezone: 'unlisted' },
    { ...daily, key: 'flow' },
  ]
  const agents = [{ ...bot, routines, webhookRoutines: [routine] }]
  const settings = { routineFlows: [{ fromAgentKey: bot.key, routineKey: 'flow' }] }
  const { first } = read(archive(transfer, { ...instance, agents, settings }))

  assert.deepEqual(
    first.schedules.map((s) => s.schedule.expression),
    ['4 * * * *', '0 0 * * *', '30 8 * * 1-5', '15 18 * * 0', '59 23 31 * *'],
  )
  assert.ok(first.schedules.every((s) => !s.requestedEnabled && s.timeZone === 'Europe/Warsaw'))
  const pending = first.manualTasks.map((task) => task.reason)

  assert.equal(pending.length, 8)
  assert.equal(pending[0], `interval 45min · ${source.exportedAt} · Europe/Warsaw`)
  assert.equal(pending[1], 'once 2026-10-01 08:30 · Europe/Warsaw')
  assert.match(pending[4] ?? '', /→ 2026-10-01/u)
  assert.match(pending[6] ?? '', /^flow /u)
  assert.doesNotMatch(JSON.stringify(pending), /unlisted/u)
})

test('bad roots, types, collisions and unsafe declarations fail without exposing their contents', () => {
  const base = { ...bundle, bots: [bot] }

  assert.equal(
    convertMigration(archive(native, { ...base, source: { application: 'mexerica-backup' } })),
    null,
  )
  for (const input of [
    archive(migrator, { ...grok, agents: [bot], source: { app: 'other' } }),
    archive(transfer, { ...instance, version: 2, agents: [bot] }),
    archive(transfer, { ...instance, agents: [bot, bot] }),
    archive(native, base, { [transfer]: '{}' }),
    archive(native, base, { 'A.md': 'a', 'a.md': 'b' }),
    archive(native, { ...base, bots: [{ ...bot, skills: true }] }),
    archive(native, { ...base, bots: [{ ...bot, avatar: 'manifest.json' }] }),
    archive(native, {
      ...base,
      bots: [{ ...bot, files: [{ path: 'safe', destination: '../escape' }] }],
    }),
    archive(migrator, { ...grok, agents: [{ ...bot, files: 'agents/other/files' }] }),
    new Map([[native, bytes('{"unlisted" invalid')]]),
  ])
    assert.throws(
      () => convertMigration(input),
      (err: unknown) => !String(err).includes('unlisted'),
    )
})

test('only OpenBot custom schedules with a standalone valid cron become paused schedules', () => {
  const custom = { kind: 'custom', expression: '15 10 * * 1-5' }
  const schedules = [
    custom,
    { ...custom, expression: '65 0 * * *' },
    { ...custom, endsAt: source.exportedAt },
  ]
  const routines = schedules.map((schedule) => ({ ...routine, schedule }))
  const agents = [{ ...bot, routines }]
  const { first } = read(archive(transfer, { ...instance, agents }))

  assert.equal(first.schedules.length, 1)
  assert.deepEqual(first.schedules[0]?.schedule, { kind: 'cron', expression: custom.expression })
  assert.equal(first.schedules[0]?.requestedEnabled, false)
  assert.equal(first.manualTasks.length, 2)
  const task = { key: 'report', name: 'Report', prompt: 'Read', timeZone: 'UTC', schedule: custom }
  const bots = [{ ...bot, schedules: [task] }]
  const result = read(archive(native, { ...bundle, bots }))

  assert.equal(result.first.schedules.length, 0)
  assert.equal(result.first.manualTasks.length, 1)
})

test('an interval keeps its safe anchorAt and duration in the manual reason', () => {
  const interval = { kind: 'interval', amount: 45, unit: 'minutes', anchorAt: source.exportedAt }
  const routines = [interval, { ...interval, anchorAt: 'unlisted' }].map((schedule) => ({
    ...routine,
    schedule,
  }))
  const { first } = read(archive(migrator, { ...grok, agents: [{ ...bot, routines }] }))

  assert.deepEqual(
    first.manualTasks.map((item) => item.reason),
    ['interval 45min · 2026-10-01T09:00:00Z · Europe/Warsaw', 'interval 45min · Europe/Warsaw'],
  )
})

test('file references preserve trailing punctuation and prefer exact filenames', () => {
  const files = 'agents/writer/files'
  const description =
    'Leia imported/guia.md. imported/guia.md!? imported/alerta! imported/guia.md.extra'
  const agents = [{ ...bot, description, files }]
  const { first } = read(
    archive(
      migrator,
      { ...grok, agents },
      {
        [`${files}/guia.md`]: 'Body',
        [`${files}/alerta`]: 'Other',
        [`${files}/alerta!`]: 'Exact',
      },
    ),
  )

  assert.equal(
    first.instructions,
    'Leia {{file:guia.md}}. {{file:guia.md}}!? {{file:alerta!}} imported/guia.md.extra',
  )
})
