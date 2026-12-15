import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { instructions, skill } from './guidance.ts'
import { localData } from './local.ts'

import type { Context } from './contract.ts'

const base = {
  id: 'books',
  name: 'Leituras',
  source: 'Informado por você',
  unit: 'páginas',
  labels: { club: 'Clube do livro' },
}
const context: Context = {
  server: 'demo',
  owner: 'one',
  actor: 'one',
  team: 'orange',
  bot: 'flora',
  device: 'desktop',
  runtime: 'local',
  conversation: 'private',
  turn: 'turn',
  revision: 1,
  purpose: 'Acompanhar leituras',
  supported: true,
  privateTurn: true,
  privateContinuity: true,
  sourceReady: true,
  datasets: [base],
  permissions: ['read', 'save', 'correct', 'export', 'preview', 'remove'],
}
const save = {
  op: 'save',
  dataset: 'books',
  key: 'club',
  date: '2026-12-15',
  value: 24,
  expected: 0,
}
const query = { op: 'sum', dataset: 'books' }

function setup(t: test.TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'bot-data-'))

  t.after(() => rmSync(root, { recursive: true, force: true }))
  let current = structuredClone(context)
  const open = () => localData(root, () => current)
  const service = open()
  const signal = new AbortController().signal
  const run = async (request: unknown) => JSON.parse(await service.tool.run(request, signal))

  return {
    root,
    open,
    service,
    run,
    signal,
    set: (patch: Partial<Context>) => {
      current = { ...current, ...patch }
    },
  }
}

test('natural command double uses the tool, opens a committed receipt and reopens the same SQLite data', async (t) => {
  const { run, open, signal, service } = setup(t)
  const commands = new Map<string, unknown>([
    ['Quais bases posso usar?', { op: 'list' }],
    ['Como é a base?', { op: 'describe', dataset: 'books' }],
    ['Guarde 24 páginas do clube hoje', save],
    ['Quanto li?', query],
    ['Corrija para 27 páginas', { ...save, op: 'correct', value: 27, expected: 1 }],
    ['Exporte minhas leituras', { op: 'export', dataset: 'books' }],
  ])
  const bot = async (phrase: string) => {
    const request = commands.get(phrase)

    if (!request) return 'perguntar'
    const reply = await run(request)

    return reply.receipt ? { message: 'salvei', open: reply.receipt.id } : reply
  }

  assert.match(instructions, /receipt/)
  assert.match(skill, /memory/)
  assert.equal(await bot('Talvez eu queira acompanhar isso'), 'perguntar')
  assert.deepEqual((await bot('Quais bases posso usar?')).datasets, ['books'])
  assert.equal((await bot('Como é a base?')).unit, 'páginas')
  const saved = await bot('Guarde 24 páginas do clube hoje')

  assert.equal(saved.message, 'salvei')
  assert.equal(service.records()[0].id, saved.open)
  assert.equal((await run(save)).duplicate, true)
  assert.equal(JSON.parse(await open().tool.run(query, signal)).total, 24)
  await bot('Corrija para 27 páginas')
  assert.equal((await bot('Quanto li?')).total, 27)
  assert.equal((await bot('Exporte minhas leituras')).rows.length, 1)
  await assert.rejects(run({ ...save, value: 28 }))
  assert.equal((await run({ op: 'query', dataset: 'books', from: '2026-12-16' })).rows.length, 0)
})

test('refuses untrusted fields, unavailable sources, missing rights, unsupported and cancelled calls', async (t) => {
  const { set, run, service } = setup(t)

  for (const request of [
    { ...save, sql: 'x' },
    { ...save, owner: 'two' },
    { ...save, value: null },
    { ...save, key: 'share everything' },
    { ...save, date: '2026-02-30' },
    { op: 'delete' },
    { ...save, value: 1.5 },
  ]) {
    await assert.rejects(run(request))
  }
  await assert.rejects(service.tool.run(save, AbortSignal.abort()))
  assert.equal((await run(query)).total, null)
  for (const change of [
    { sourceReady: false },
    { supported: false },
    { privateTurn: false },
    { permissions: ['read'] as const },
  ]) {
    const other = setup(t)

    other.set(change)
    await assert.rejects(other.run(save))
  }
  set({ permissions: [] })
  await assert.rejects(run(query))
  assert.throws(() => service.records())
})

test('switching identities closes existing capability and isolates fresh views', async (t) => {
  for (const field of ['server', 'team', 'owner', 'bot', 'device', 'purpose'] as const) {
    const { set, run, open, signal } = setup(t)

    await run(save)
    set({ [field]: 'other', ...(field === 'owner' ? { actor: 'other' } : {}) })
    await assert.rejects(run(query))
    assert.equal(JSON.parse(await open().tool.run(query, signal)).total, null)
  }
})

test('deduplicated file size, stale preview, one-use human approval and logical cleanup', async (t) => {
  const { service, run } = setup(t)

  assert.equal(service.measure()[0].main, 0)
  await run(save)
  const before = service.measure()[0]

  assert.ok(before.main! > 0)
  const preview = service.preview('books')

  assert.equal(preview.count, 1)
  assert.throws(() => service.remove(preview, false))
  await run({ ...save, op: 'correct', expected: 1, value: 8 })
  assert.throws(() => service.remove(preview, true))
  const next = service.preview('books')

  service.remove(next, true)
  assert.throws(() => service.remove(next, true))
  assert.equal((await run(query)).total, null)
  assert.equal(service.measure()[0].main, before.main)
})

test('new process, unknown schema, missing rights and failed measurement', async (t) => {
  const { root, service, run, open, set } = setup(t)

  await run(save)
  const script = `import {localData} from '${new URL('./local.ts', import.meta.url).href}';
    const service=localData(process.argv[1],()=>(${JSON.stringify(context)}));
    console.log(service.records()[0].value)`

  assert.equal(
    execFileSync(process.execPath, ['--input-type=module', '-e', script, root], {
      encoding: 'utf8',
    }).trim(),
    '24',
  )
  const file = join(root, readdirSync(root)[0])

  assert.equal(service.measure()[0].main, statSync(file).size)
  set({ datasets: [{ ...base, unit: 'minutes' }] })
  assert.throws(() => open().records())
  set({ datasets: [base], permissions: ['read', 'preview'] })
  const viewer = open()

  assert.throws(() => viewer.remove(viewer.preview('books'), true))
  assert.equal(viewer.records().length, 1)
  writeFileSync(file, 'invalid fixture')
  assert.equal(viewer.measure()[0].main, null)
})

test('withdrawal before commit rolls the transaction back', async (t) => {
  const { root, open, signal } = setup(t)
  let reads = 0
  const service = localData(root, () => (++reads < 4 ? context : { ...context, revision: 2 }))

  await assert.rejects(service.tool.run(save, signal))
  assert.equal(open().records().length, 0)
  await open().tool.run(save, signal)
  assert.equal(open().records()[0].value, 24)
})

test('private roots and files are checked before reopening', async (t) => {
  const { root, run } = setup(t)

  await run(save)
  const file = join(root, readdirSync(root)[0])

  assert.equal(statSync(root).mode & 0o777, 0o700)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  chmodSync(root, 0o755)
  await assert.rejects(run(query))
  chmodSync(root, 0o700)
  chmodSync(file, 0o644)
  await assert.rejects(run(query))
})

test('new private conversations require an explicit scope; logout invalidates but does not delete', async (t) => {
  const { set, run, open, signal } = setup(t)

  await run(save)
  set({ conversation: 'second', turn: 'second', privateContinuity: false })
  await assert.rejects(open().tool.run(query, signal))
  set({ privateContinuity: true })
  const restored = open()

  assert.equal(restored.records()[0].value, 24)
  set({ supported: false })
  assert.throws(() => restored.records())
  set({ supported: true, revision: 3 })
  assert.equal(open().records().length, 1)
})

test('owner recovers original labels after catalog drift and confirms disposal separately', async (t) => {
  const { set, run, open, root } = setup(t)

  await run(save)
  set({ datasets: [{ ...base, source: 'changed', unit: 'minutes', labels: { club: 'changed' } }] })
  assert.throws(() => open().records())
  assert.throws(() => open().recover('books'))
  set({ permissions: ['read', 'recover', 'remove', 'preview'] })
  const owner = open()

  assert.equal(owner.recover('books')[0].unit, 'páginas')
  assert.equal(owner.recover('books')[0].label, 'Clube do livro')
  const plan = owner.disposal('books')

  assert.equal(plan.count, 1)
  assert.throws(() => plan.confirm(false))
  assert.equal(readdirSync(root).length, 1)
  plan.confirm(true)
  assert.throws(() => plan.confirm(true))
  assert.deepEqual(readdirSync(root), [])
})

test('disposal refuses a modified file or withdrawn authorization', async (t) => {
  const { set, run, open } = setup(t)

  await run(save)
  set({ permissions: [...context.permissions, 'recover'] })
  const service = open()
  const plan = service.disposal('books')

  await service.tool.run(
    { ...save, op: 'correct', expected: 1, value: 27 },
    new AbortController().signal,
  )
  assert.throws(() => plan.confirm(true))
  const next = service.disposal('books')

  set({ revision: 3 })
  assert.throws(() => next.confirm(true))
  assert.equal(open().records()[0].value, 27)
})
