import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { BotDataDeviceStream, withBotData } from './device.ts'
import { botDataHost, botDataRoot } from './host.ts'

import type { Account } from './host.ts'

const scope = {
  team: 'team-1',
  bot: 'bot-1',
  botName: 'Flora',
  conversation: 'chat-1',
  turn: 'turn-1',
}
const create = {
  op: 'create',
  dataset: 'reading',
  name: 'Leituras',
  unit: 'páginas',
  source: 'Informado por você',
  purpose: 'Acompanhar a leitura diária',
  labels: { club: 'Clube do livro' },
}
const save = {
  op: 'save',
  dataset: 'reading',
  key: 'club',
  date: '2026-12-22',
  value: 24,
  expected: 0,
}

function setup(t: test.TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'bot-data-host-')))

  t.after(() => rmSync(home, { recursive: true, force: true }))
  let account: Account = { server: 'https://server.test', owner: 'ana' }
  const current = () => account
  const host = botDataHost(current, () => botDataRoot(home))
  /** The same frame apps/backend/src/mexerica/bot-data/device.ts sends. */
  const ask = (request: unknown, over: { owner?: string; scope?: object } = {}) =>
    new Promise<{ result?: never; error?: string }>((resolve) => {
      const stream = new BotDataDeviceStream(host, current)

      stream.addEventListener('message', ({ data }) => resolve(JSON.parse(String(data))))
      stream.addEventListener('open', () =>
        stream.send(JSON.stringify({ owner: 'ana', scope, request, ...over })),
      )
    })
  const ok = async (request: unknown, over = {}) => {
    const { result, error } = await ask(request, over)

    assert.equal(error, undefined)

    return result as unknown as Record<string, unknown>
  }

  return {
    home,
    host,
    ask,
    ok,
    signIn: (next: Account) => {
      account = next
    },
  }
}

test('a Bot starts a dataset, saves, corrects and sums; the person sees it and deletes it', async (t) => {
  const { host, ok, ask, home } = setup(t)

  assert.deepEqual(await ok({ op: 'list' }), { datasets: [] })
  await ok(create)
  assert.match((await ask(create)).error ?? '', /already exists/)
  const { receipt } = (await ok(save)) as { receipt: { id: string } }

  assert.equal((await ok(save)).duplicate, true)
  await ok({ ...save, op: 'correct', value: 27, expected: 1 })
  await ok({ op: 'extend', dataset: 'reading', labels: { study: 'Estudos', club: 'Outro nome' } })
  await ok({ ...save, key: 'study', value: 10 })
  assert.deepEqual(await ok({ op: 'sum', dataset: 'reading' }), {
    total: 37,
    count: 2,
    unit: 'páginas',
  })

  const { databases, records } = host.view()

  assert.equal(databases.length, 1)
  assert.equal(databases[0].bot, 'Flora')
  assert.ok(databases[0].main)
  const rows = records[databases[0].id]

  assert.equal(rows.length, 2)
  assert.equal(rows.find((row) => row.id === receipt.id)?.label, 'Clube do livro')
  assert.ok(rows.every((row) => row.bot === 'Flora' && row.purpose === create.purpose))

  const stale = host.preview(databases[0].id)

  await ok({ ...save, date: '2026-12-21' })
  assert.throws(() => host.confirm(stale.token))
  assert.equal(host.view().records[databases[0].id].length, 3)

  const plan = host.preview(databases[0].id)

  assert.equal(plan.count, 3)
  host.confirm(plan.token)
  assert.throws(() => host.confirm(plan.token))
  assert.deepEqual(host.view(), { databases: [], records: {} })
  assert.deepEqual(readdirSync(join(home, '.mexerica', 'bot-data')), [])
})

test('a dataset with nothing saved is listed and can be removed', async (t) => {
  const { host, ok } = setup(t)

  await ok(create)
  const [usage] = host.view().databases
  const plan = host.preview(usage.id)

  assert.equal(plan.count, 0)
  host.confirm(plan.token)
  assert.equal(host.view().databases.length, 0)
})

test('another person, Bot, team or server never sees the records', async (t) => {
  const { host, ok, ask, signIn } = setup(t)

  await ok(create)
  await ok(save)
  for (const over of [{ bot: 'bot-2' }, { team: 'team-2' }]) {
    assert.deepEqual(await ok({ op: 'list' }, { scope: { ...scope, ...over } }), { datasets: [] })
    assert.match(
      (await ask({ op: 'sum', dataset: 'reading' }, { scope: { ...scope, ...over } })).error ?? '',
      /No such dataset/,
    )
  }
  assert.ok((await ask({ op: 'list' }, { owner: 'bia' })).error)
  signIn({ server: 'https://server.test', owner: 'bia' })
  assert.equal(host.view().databases.length, 0)
  assert.ok((await ask({ op: 'list' })).error)
  signIn({ server: 'https://other.test', owner: 'ana' })
  assert.equal(host.view().databases.length, 0)
  signIn(null)
  assert.throws(() => host.view())
  assert.ok((await ask({ op: 'list' })).error)
})

test('the tool can never delete, and refuses what the contract does not name', async (t) => {
  const { ok, ask, host } = setup(t)

  await ok(create)
  await ok(save)
  for (const request of [
    { op: 'remove', dataset: 'reading' },
    { op: 'export', dataset: 'reading' },
    { op: 'confirm', dataset: 'reading' },
    { ...create, dataset: '../x' },
    { ...create, dataset: 'other', extra: 1 },
    { ...create, dataset: 'other', labels: {} },
    null,
  ])
    assert.ok((await ask(request)).error)
  assert.equal(((await ok({ op: 'preview', dataset: 'reading' })) as { count: number }).count, 1)
  assert.equal(host.view().databases.length, 1)
})

test('a system error never carries a path or its own text to the Bot', async () => {
  const fail = () => Promise.reject(new Error("EACCES: permission denied, open '/home/ana/x'"))
  const stream = new BotDataDeviceStream({ call: fail }, () => ({ server: 's', owner: 'ana' }))
  const answer = new Promise((resolve) => {
    stream.addEventListener('message', ({ data }) => resolve(JSON.parse(String(data))))
  })

  stream.addEventListener('open', () =>
    stream.send(JSON.stringify({ owner: 'ana', scope, request: { op: 'list' } })),
  )
  assert.deepEqual(await answer, { error: 'Local data unavailable' })
})

test('a linked folder is refused, and the computer says it keeps records', (t) => {
  const { home } = setup(t)

  botDataRoot(home)
  rmSync(join(home, '.mexerica', 'bot-data'), { recursive: true })
  symlinkSync(home, join(home, '.mexerica', 'bot-data'))
  assert.throws(() => botDataRoot(home))
  assert.equal(withBotData(() => ({ agents: {} }) as never)().botDataDevice, true)
})
