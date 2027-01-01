// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Saved requests on the small Mac of fake-mac.ts, with the real session, engine and store.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { SAVED_IPC } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import { jumpClock } from '../../../../../test-fixtures/clock/jump-clock.ts'
import { fakeMac, fakeSession } from '../fake-mac.ts'
import { readWorkSteps } from '../work-step.ts'
import { createSavedHost } from './host.ts'
import { createRecorder } from './recorder.ts'
import { savedStore } from './store.ts'
import { createTarget } from './target.ts'

import type {
  SavedCommand,
  SavedReply,
  SavedStep,
} from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { BarUpdate } from '../../../../../../../packages/skyberga/src/bar.ts'
import type { FakeMac } from '../fake-mac.ts'
import type { QuickRunResult } from '../quick-runner-types.ts'

jumpClock()

const codec = { seal: (value: string) => Buffer.from(value), open: String }
const open = (app: string): SavedStep => ({ action: 'open_app', app })
const type = (label: string, text: string): SavedStep => ({
  action: 'type',
  role: 'AXTextField',
  label,
  text,
})
const louder: SavedStep = { action: 'volume', change: 'up' }
const BOT = (): QuickRunResult => ({ handled: false })

type Context = { after: (fn: () => unknown) => void }

async function rig(context: Context, change: (mac: FakeMac) => void = () => {}) {
  const root = await mkdtemp(join(tmpdir(), 'saved-host-'))

  context.after(() => rm(root, { recursive: true, force: true }))
  const mac = fakeMac()

  change(mac)
  const session = await fakeSession(mac)
  const bar: NonNullable<BarUpdate['saved']>[] = []
  const handlers = new Map<string, (event: unknown, value: unknown) => Promise<unknown>>()
  const frame = { url: 'app://./index.html', send: () => {} }
  const sender = { mainFrame: frame, isDestroyed: () => false }
  const live = { on: true, account: 'a', busy: false, volume: () => {} }
  const apps = ['Safari', 'Messenger', 'Notes']
  const host = createSavedHost({
    ipc: {
      handle: (channel, handler) => void handlers.set(channel, handler as never),
      removeHandler: (channel) => void handlers.delete(channel),
    },
    trusted: () => ({ url: frame.url, owner: () => session.owner, approvalFocused: () => false }),
    windows: () => [],
    controller: session.controller,
    work: session.work,
    engine: () => session.steps,
    busy: () => live.busy,
    volume: async (change) => {
      mac.acted.push(`volume:${change}`)
      live.volume()

      return true
    },
    locale: () => 'en',
    on: () => live.on,
    account() {
      if (!live.account) throw new Error('Not signed in')

      return live.account
    },
    store: savedStore(root, () => codec),
    target: createTarget({
      async resolve(name) {
        const found = apps.find((app) => app.toLowerCase() === name.toLowerCase())

        return found
          ? { name: found, bundleId: `test.${found}`, sensitive: false, ownApp: false }
          : null
      },
    }),
    handled: () => {},
    moved() {
      const now = host.progress()

      if (now) bar.push(now)
    },
  })
  const ask = (command: SavedCommand) =>
    handlers.get(SAVED_IPC)!({ sender, senderFrame: frame }, command) as Promise<SavedReply>
  const until = async (ready: () => boolean) => {
    const end = performance.now() + 20_000

    while (!ready()) {
      assert.ok(performance.now() < end, 'waited too long')
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }
  const ended = async () => {
    await until(() => bar.some((one) => one.ending))
    const ending = bar.at(-1)!.ending

    bar.length = 0

    return ending
  }
  const add = async (name: string, steps: SavedStep[]) => {
    const reply = await ask({ type: 'save', name, steps })

    assert.ok(reply.ok, JSON.stringify(reply))

    return reply.id!
  }
  const say = (text: string) => host.hears(text, BOT)

  return { ...session, mac, host, ask, say, add, ended, until, live, bar, handlers, sender }
}

test('taught by a sentence, two apps open with no Bot', async (t) => {
  const { say, ask, mac, ended } = await rig(t)

  await say('when I say good morning, open Messenger and Notes')
  assert.deepEqual(mac.acted, [])
  assert.equal((await ask({ type: 'state' })).state.card?.kind, 'saved')
  assert.equal((await say('Good morning!')).handled, true)
  assert.equal(await ended(), 'done')
  assert.deepEqual(mac.acted, ['open:test.messenger', 'open:com.apple.Notes'])
})

test('a sentence that is no saved request goes on exactly as said', async (t) => {
  const { host, live } = await rig(t)
  const heard: string[] = []
  const next = (text: string) => {
    heard.push(text)

    return { handled: false } as const
  }

  assert.deepEqual(await host.hears('Bom dia', next), { handled: false })
  live.on = false
  await host.hears('salve isso como bom dia', next)
  live.account = ''
  assert.deepEqual(heard, ['Bom dia', 'salve isso como bom dia'])
})

test('a site and the fields of a form are filled, and nothing is sent', async (t) => {
  const { add, say, mac, ended } = await rig(t)

  await add('fill it', [
    { action: 'open_url', url: 'https://lab.test/form' },
    type('Name', 'Ana'),
    type('Email', 'ana@lab.test'),
  ])
  await say('fill it')
  assert.equal(await ended(), 'done')
  assert.deepEqual(
    mac.windows.Safari!.controls.slice(0, 2).map(({ value }) => value),
    ['Ana', 'ana@lab.test'],
  )
  assert.deepEqual(mac.sent, [])
})

test('a menu and a key, with the volume in the middle, keep their order', async (t) => {
  const { add, say, mac, ended } = await rig(t, (mac) => {
    mac.windows.Notes!.key = (m, key) => {
      m.windows.Notes!.title = `Notes ${key}`
    }
  })

  await add('new note', [
    open('Notes'),
    { action: 'menu', menu: 'File > New Note' },
    louder,
    { action: 'keys', keys: 'cmd+n' },
  ])
  await say('new note')
  assert.equal(await ended(), 'done')
  assert.deepEqual(mac.acted, [
    'open:com.apple.Notes',
    'Notes:File > New Note',
    'volume:up',
    'Notes:cmd+n',
  ])
})

test('pause holds it and continue goes on, and a later request of the Bot still starts', async (t) => {
  const { add, say, mac, work, ended, live, steps, controller } = await rig(t)

  await add('two', [open('Messenger'), louder, open('Notes')])
  live.volume = () => work.pause()
  await say('two')
  await new Promise((resolve) => setTimeout(resolve, 3000))
  assert.deepEqual(mac.acted, ['open:test.messenger', 'volume:up'])
  await work.resume()
  assert.equal(await ended(), 'done')
  assert.equal(mac.acted.at(-1), 'open:com.apple.Notes')
  const bot = readWorkSteps([open('Safari')])!

  assert.ok(steps.start(controller.grant()!, 'turn', 'bot', bot, 1))
  assert.equal((await steps.wait('bot', 20_000))?.status, 'done')
})

test('a stop from the server, "cancel" and closing the bar cut it', async (t) => {
  for (const cut of ['server', 'cancel', 'close'] as const) {
    const { add, say, mac, live, steps, host, controller, work } = await rig(t)
    let stopped = false

    await add('two', [open('Messenger'), louder, open('Notes')])
    live.volume = () => {
      stopped = true
      if (cut === 'server') steps.drop({ at: Date.now() })
      else if (cut === 'cancel')
        void host.hears('cancel', () => ({ handled: true, ok: true, intent: 'control' }))
      else work.stop()
    }
    await say('two')
    await new Promise((resolve) => setTimeout(resolve, 3000))
    assert.ok(stopped, cut)
    assert.deepEqual(mac.acted, ['open:test.messenger', 'volume:up'], cut)
    if (cut !== 'close') assert.ok(controller.grant(), cut)
  }
})

test('a failure tells the step, and "continue from here" does the rest', async (t) => {
  const { add, say, ask, mac, ended, until } = await rig(t)
  const id = await add('note', [
    open('Notes'),
    { action: 'click', role: 'AXButton', label: 'Archive note' },
    open('Messenger'),
  ])

  await say('note')
  assert.equal(await ended(), 'failed')
  const card = async () => (await ask({ type: 'state' })).state.card
  const stopped = await card()

  assert.ok(stopped?.kind === 'stopped')
  assert.equal(stopped.at, 1)
  assert.ok(stopped.note)
  mac.windows.Notes!.controls.push({ role: 'AXButton', label: 'Archive note' })
  assert.ok((await ask({ type: 'run', id, from: 1 })).ok)
  await until(() => mac.acted.includes('open:test.messenger'))
  assert.equal(mac.acted.filter((what) => what === 'open:com.apple.Notes').length, 1)
})

test('what was just done is saved by name, and what has no record is not', async (t) => {
  const { host, ask } = await rig(t)
  const done = (intent: 'open_app' | 'scroll' | 'control') => () =>
    ({ handled: true, ok: true, intent }) as const
  const now = async () => (await ask({ type: 'state' })).state.now

  await host.hears('open Notes', done('open_app'))
  await host.hears('pause', done('control'))
  await host.hears('open Messenger', done('open_app'))
  assert.deepEqual(await now(), { steps: [open('Notes'), open('Messenger')] })
  await host.hears('save this as both', BOT)
  assert.deepEqual(
    (await ask({ type: 'state' })).state.list.map(({ name, steps }) => [name, steps.length]),
    [['both', 2]],
  )
  await host.hears('de novo', done('scroll'))
  assert.deepEqual(await now(), { why: 'other' })
})

test('the switch going off, another account and a Bot request keep it from running', async (t) => {
  const { add, say, ask, live, mac } = await rig(t)
  const id = await add('two', [open('Notes')])

  live.busy = true
  assert.deepEqual(await say('two'), {
    handled: true,
    ok: false,
    intent: 'control',
    error: 'quick_unsupported',
  })
  live.busy = false
  live.on = false
  assert.deepEqual(await say('two'), { handled: false })
  const reply = await ask({ type: 'run', id })

  assert.ok(!reply.ok && reply.problem === 'not_act')
  live.on = true
  live.account = 'b'
  assert.deepEqual(await say('two'), { handled: false })
  assert.deepEqual((await ask({ type: 'state' })).state.list, [])
  live.account = 'a'
  assert.equal((await ask({ type: 'state' })).state.list.length, 1)
  assert.deepEqual(mac.acted, [])
})

test('signing out and in again keeps the list, and another account never sees it', async (t) => {
  const { add, say, ask, live, mac, ended } = await rig(t)

  await add('two', [open('Notes')])
  live.account = ''
  assert.deepEqual(await say('two'), { handled: false })
  assert.equal(await ask({ type: 'state' }), null)
  live.account = 'b'
  assert.deepEqual((await ask({ type: 'state' })).state.list, [])
  live.account = ''
  assert.deepEqual(await say('two'), { handled: false })
  live.account = 'a'
  assert.equal((await ask({ type: 'state' })).state.list.length, 1)
  await say('two')
  assert.equal(await ended(), 'done')
  assert.deepEqual(mac.acted, ['open:com.apple.Notes'])
})

test('the list is edited, deleted with undo, and only trusted pages may ask', async (t) => {
  const { add, ask, say, handlers, host } = await rig(t)
  const id = await add('Bom dia', [open('Notes')])
  const taken = await ask({ type: 'save', name: 'bom dia!', steps: [open('Notes')] })

  assert.ok(!taken.ok && taken.problem === 'taken')
  const unclear = await ask({
    type: 'save',
    id,
    name: 'Bom dia',
    steps: [open('Notes'), { text: 'make coffee' }],
  })

  assert.ok(!unclear.ok && unclear.problem === 'unclear' && unclear.at === 1)
  const edited = await ask({
    type: 'save',
    id,
    name: 'Bom dia',
    steps: [{ text: 'abra o Messenger' }, { text: 'Turn up the volume' }],
  })

  assert.deepEqual(edited.state.list[0]!.steps, [open('Messenger'), louder])
  await say('delete the request bom dia')
  assert.equal((await ask({ type: 'state' })).state.card?.kind, 'removed')
  assert.equal((await ask({ type: 'restore', id })).state.list.length, 1)
  const page = { url: 'https://other.test', send: () => {} }
  const stranger = { sender: { mainFrame: page, isDestroyed: () => false }, senderFrame: page }

  assert.equal(await handlers.get(SAVED_IPC)!(stranger, { type: 'state' }), null)
  assert.equal(await ask({ type: 'nothing' } as never), null)
  host.dispose()
  assert.equal(handlers.size, 0)
})

test('jobs of the step engine are "this", but not a saved run nor half of a locked one', () => {
  let time = 0
  const recorder = createRecorder(
    () => 'a:session',
    () => time,
  )
  const steps = readWorkSteps([open('Notes'), open('Messenger')])!
  const report = (
    index: number,
    status: 'done' | 'failed',
    reason?: 'locked' | 'protected_app',
  ) => ({
    index,
    status,
    ms: 1,
    ...(reason && { reason }),
  })
  const after = (turn: string, ...reports: ReturnType<typeof report>[]) => {
    recorder.forget()
    recorder.job(turn, steps, reports)

    return recorder.now()
  }
  const both = [report(0, 'done'), report(1, 'done')]

  assert.deepEqual(after('turn', ...both), { steps: [open('Notes'), open('Messenger')] })
  assert.equal(after('saved:1', ...both), null)
  assert.deepEqual(after('turn', report(0, 'done'), report(1, 'failed')), {
    steps: [open('Notes')],
  })
  assert.deepEqual(after('turn', report(0, 'done'), report(1, 'failed', 'locked')), {
    why: 'secret',
  })
  assert.deepEqual(after('turn', report(0, 'done'), report(1, 'failed', 'protected_app')), {
    why: 'other',
  })
  after('turn', ...both)
  time = 11 * 60_000
  assert.equal(recorder.now(), null)
})
