import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'

import { SPACE_TOOL } from './berga-tool'
import { analyzeSpace, keepCleanup } from './maintenance'
import { diskCleanup, diskReport } from './report'

import type { MaintenanceDeps } from './maintenance'
import type { SpecialistCleanup, SpecialistRun } from './store'

const scope = { userId: 'ana', teamId: 'team' }
const report = {
  scan: 1,
  measured: 2,
  places: 2,
  freeBytes: 10 * 1024 ** 3,
  totalBytes: 500 * 1024 ** 3,
  items: [
    { id: 'npm', verdict: 'again', bytes: 3 * 1024 ** 3, idleDays: 12, partial: false },
    { id: 'downloads', verdict: 'ask', bytes: 9 * 1024 ** 3, idleDays: 0, partial: true },
  ],
  unread: ['otherCaches'],
}

function fake(overrides: Partial<MaintenanceDeps> = {}) {
  const runs: SpecialistRun[] = []
  const cleanups: SpecialistCleanup[] = []
  const asked: string[] = []
  let on = true
  const deps: MaintenanceDeps = {
    enabled: () => true,
    cleanup: () => true,
    store: {
      isOn: () => Promise.resolve(on),
      setOn: (_user, _specialist, next) => {
        on = next

        return Promise.resolve()
      },
      add: (run) => {
        runs.push(run)

        return Promise.resolve()
      },
      list: () => Promise.resolve(runs),
      addCleanup: (cleanup) => {
        cleanups.push(cleanup)

        return Promise.resolve()
      },
      listCleanups: () => Promise.resolve(cleanups),
    },
    hosts: () =>
      Promise.resolve([
        { deviceId: 'mac', label: 'Mac da Ana', platform: 'macos' },
        { deviceId: 'phone', label: 'iPhone', platform: 'ios' },
      ]),
    member: () => Promise.resolve(true),
    ask: async ({ deviceId }, _scan, still) => {
      expect(await still()).toBe(true)
      asked.push(deviceId)

      return { ok: true, data: report }
    },
    now: () => new Date(0),
    ...overrides,
  }

  return { deps, runs, cleanups, asked }
}

const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error: unknown) => (error as { code?: string }).code,
  )

test('the analysis of an own Mac is kept with who asked for it', async () => {
  const { deps, runs } = fake()

  await analyzeSpace(scope, 'mac', 'person', undefined, deps)
  expect(runs).toHaveLength(1)
  expect(runs[0]).toMatchObject({ ...scope, askedBy: 'person', device: { id: 'mac' }, report })
})

test('turned off, or on a device that is not an own Mac, nothing is asked', async () => {
  const { deps, asked } = fake()

  expect(await codeOf(analyzeSpace(scope, 'phone', 'person', undefined, deps))).toBe(
    'device_not_found',
  )
  expect(await codeOf(analyzeSpace(scope, 'other', 'berga', undefined, deps))).toBe(
    'device_not_found',
  )
  await deps.store.setOn('ana', 'maintenance', false)
  expect(await codeOf(analyzeSpace(scope, 'mac', 'berga', undefined, deps))).toBe('maintenance_off')
  expect(asked).toEqual([])
})

test('a Mac away, an older Desktop and a strange answer each say so and keep nothing', async () => {
  const failing = (code: 'device_offline' | 'unsupported' | 'busy') =>
    fake({ ask: () => Promise.resolve({ ok: false, error: { code, message: '' } }) })
  const strange = { ...report, items: [{ ...report.items[0], id: '/Users/ana/secret' }] }
  const cases = [
    [fake({ ask: () => Promise.resolve(null) }), 'maintenance_offline'],
    [failing('device_offline'), 'maintenance_offline'],
    [failing('unsupported'), 'maintenance_update'],
    [failing('busy'), 'maintenance_failed'],
    [fake({ ask: () => Promise.resolve({ ok: true, data: strange }) }), 'maintenance_failed'],
  ] as const

  for (const [{ deps, runs }, code] of cases) {
    expect(await codeOf(analyzeSpace(scope, 'mac', 'person', undefined, deps))).toBe(code)
    expect(runs).toEqual([])
  }
})

test('an analysis still going is answered, and kept only at its end', async () => {
  const seen: (number | undefined)[] = []
  const { deps, runs } = fake({
    ask: (_target, scan) => {
      seen.push(scan)

      return Promise.resolve({ ok: true, data: { ...report, measured: seen.length < 3 ? 1 : 2 } })
    },
  })
  const part = await SPACE_TOOL.read({ scope }, {}, deps, 0)

  expect(part).toMatchObject({ goOnWith: 1, measuredPlaces: '1 of 2' })
  expect(runs).toEqual([])
  const whole = await SPACE_TOOL.read({ scope }, { goOnWith: 1 }, deps, 1000)

  expect(whole).not.toHaveProperty('goOnWith')
  expect(seen).toEqual([undefined, 1, 1])
  expect(runs).toHaveLength(1)
})

test('a report holds no text of the Mac’s own', () => {
  expect(diskReport.safeParse(report).success).toBe(true)
  expect(diskReport.safeParse({ ...report, path: '/Users/ana' }).success).toBe(false)
  expect(
    diskReport.safeParse({ ...report, items: [{ ...report.items[0], name: 'secret' }] }).success,
  ).toBe(false)
})

test('Berga gets why, how old and how much, and asks which Mac when there are two', async () => {
  const { deps, runs } = fake()
  const answer = await SPACE_TOOL.read({ scope }, {}, deps)

  expect(answer.items[0]).toEqual({
    name: 'npm cache',
    upToGb: 3,
    daysWithoutChange: 12,
    why: expect.stringContaining('built again'),
    ifRemoved: 'again',
  })
  expect(answer.items[1]).toMatchObject({ atLeastGb: 9 })
  expect(runs[0]?.askedBy).toBe('berga')
  const two = fake({
    hosts: () =>
      Promise.resolve([
        { deviceId: 'a', label: 'One', platform: 'macos' },
        { deviceId: 'b', label: 'Two', platform: 'macos' },
      ]),
  })

  expect(await codeOf(SPACE_TOOL.read({ scope }, {}, two.deps))).toBe('device_unclear')
  await SPACE_TOOL.read({ scope }, { computer: 'Two' }, two.deps)
  expect(two.asked).toEqual(['b'])
})

test('Berga tells chats and folders apart, by counts and never by name', async () => {
  const parts = { total: 9, idle: 6, outside: 3, unsent: 2, unsure: 1 }
  const work = { id: 'capyWork', verdict: 'ask', bytes: 1024 ** 3, idleDays: 0, partial: false }
  const data = {
    ...report,
    items: [
      { ...work, parts },
      { ...work, id: 'codexChats', parts: { total: 4, idle: 3 } },
      { ...work, id: 'podman' },
    ],
  }
  const { deps } = fake({ ask: () => Promise.resolve({ ok: true, data }) })
  const { items, ifRemoved, deviceId } = await SPACE_TOOL.read({ scope }, {}, deps)

  expect(deviceId).toBe('mac')
  expect(items[0]).toMatchObject({
    name: 'Capy work folders',
    ifRemoved: 'files',
    folders: 9,
    foldersIdleMoreThan5Days: 6,
    foldersWithWorkOnlyOnThisMac: 2,
    foldersWithNoKnownCopy: 3,
    foldersNotChecked: 1,
  })
  expect(items[1]).toMatchObject({ chats: 4, chatsIdleMoreThan5Days: 3 })
  expect(items[1]).not.toHaveProperty('folders')
  expect(items[2]).toMatchObject({ ifRemoved: 'machines' })
  expect(Object.keys(ifRemoved)).toEqual(expect.arrayContaining(items.map((i) => i.ifRemoved)))
  const named = { ...data, items: [{ ...work, parts: { ...parts, names: ['secret'] } }] }

  expect(diskReport.safeParse(named).success).toBe(false)
})

test('the only thing ever asked of a Mac here is the read-only analysis', () => {
  const sent = ['../device-apps/mac-transport.ts', ...readdirSync(import.meta.dir)]
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => readFileSync(`${import.meta.dir}/${name}`, 'utf8'))
    .join('\n')

  expect([...sent.matchAll(/app: 'storage',\s+op: '(\w+)'/gu)].map((match) => match[1])).toEqual([
    'analyze',
  ])
})

test('a cleanup is kept for an own Mac only, without anything but areas and sizes', async () => {
  const { deps, cleanups, asked } = fake()
  const cleanup = { freeBefore: 1, freeAfter: 2, items: [{ id: 'npm', result: 'removed' }] }

  await keepCleanup(scope, 'mac', diskCleanup.parse(cleanup), deps)
  expect(cleanups).toMatchObject([{ ...scope, device: { id: 'mac' }, cleanup }])
  expect(await codeOf(keepCleanup(scope, 'other', diskCleanup.parse(cleanup), deps))).toBe(
    'device_not_found',
  )
  expect(cleanups).toHaveLength(1)
  for (const extra of [
    { ...cleanup, path: '/Users/ana' },
    { ...cleanup, items: [{ id: 'npm', result: 'removed', path: '/Users/ana' }] },
    { ...cleanup, items: [{ id: '/Users/ana', result: 'removed' }] },
  ])
    expect(diskCleanup.safeParse(extra).success).toBe(false)
  // The server never asks a Mac to remove anything.
  expect(asked).toEqual([])
})
