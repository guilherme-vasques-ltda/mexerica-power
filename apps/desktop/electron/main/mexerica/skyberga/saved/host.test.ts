// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { createCipheriv, createDecipheriv, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, test } from 'node:test'

import { isSavedReply } from '../../../../../shared/mexerica/skyberga-saved/messages.ts'
import { SAVED_IPC, isSavedState } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import { jumpClock } from '../../../../../test-fixtures/clock/jump-clock.ts'
import { fakeMac, fakeSession } from '../fake-mac.ts'
import { readWorkSteps } from '../work-step.ts'

import { createSavedHost } from './host.ts'
import { createSavedStore } from './store.ts'

import type {
  SavedCommand,
  SavedReply,
  SavedStep,
} from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { FakeMac } from '../fake-mac.ts'
import type { WorkReport } from '../step-left.ts'
import type { SavedHostDeps } from './host.ts'
import type { Vault } from './store.ts'

jumpClock()
const key = Buffer.alloc(16, 7)
const iv = Buffer.alloc(16, 32)
/** As the vault of a Mac: what was changed by hand may still open. */
const lock: NonNullable<Vault> = {
  seal(text) {
    // eslint-disable-next-line sonarjs/encryption-secure-mode -- As the vault of a Mac, on purpose.
    const cipher = createCipheriv('aes-128-cbc', key, iv)

    return Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  },
  open(bytes) {
    const plain = createDecipheriv('aes-128-cbc', key, iv)

    return Buffer.concat([plain.update(bytes), plain.final()]).toString('utf8')
  },
}
const roots: string[] = []

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

async function rig(change: (mac: FakeMac) => void = () => {}, vault: Vault = lock) {
  const root = join(await mkdtemp(join(tmpdir(), 'saved-')), 'saved')
  const mac = fakeMac()

  change(mac)
  roots.push(root)
  const ref: { host?: ReturnType<typeof createSavedHost> } = {}
  const session = await fakeSession(mac, {
    over: (job) => ref.host?.over(job),
  })
  const at = { account: 'hub#ana', on: true, answering: false, ai: false }
  const asked: string[] = []
  /** What the AI does with the message, in a turn of its own. */
  const ai = { does: async (_messageId: string) => {}, stopped: 0, forgot: 0 }
  const volume: string[] = []
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const sent: unknown[] = []
  const frame = { url: 'app://panel', send: (_: string, state: unknown) => sent.push(state) }
  const sender = { mainFrame: frame, isDestroyed: () => false, once() {} }
  const host = createSavedHost({
    ipc: {
      handle: (name: string, run: (...args: unknown[]) => unknown) => handlers.set(name, run),
      removeHandler: (name: string) => handlers.delete(name),
    } as unknown as SavedHostDeps['ipc'],
    trusted: () => ({
      url: 'app://panel',
      owner: () => session.owner,
      approvalFocused: () => false,
    }),
    store: createSavedStore(root, () => vault),
    on: () => at.on,
    account: () => at.account,
    locale: () => 'pt-BR',
    grant: () => session.controller.grant(),
    steps: session.steps,
    work: session.work,
    answering: () => at.answering,
    mayAsk: () => at.ai,
    forgetPurchase() {
      ai.forgot++
    },
    ask(text) {
      asked.push(text)
      const messageId = randomUUID()
      let finish = (_how: 'done' | 'failed') => {}
      const ended = new Promise<'done' | 'failed'>((resolve) => {
        finish = resolve
      })

      void Promise.resolve()
        .then(() => ai.does(messageId))
        .then(() => finish('done'))

      return {
        messageId,
        ended,
        stop() {
          ai.stopped++
          finish('failed')
        },
      }
    },
    async volume(change) {
      volume.push(change)

      return true
    },
    target: async (app) =>
      Object.keys(mac.windows).some((name) => name.toLowerCase() === app.toLowerCase())
        ? { action: 'open_app', app }
        : null,
    barChanged: () => {},
  })

  ref.host = host
  let count = 0
  const command = async (value: SavedCommand) => {
    const reply = await handlers.get(SAVED_IPC)!({ sender, senderFrame: frame }, value)

    assert.ok(isSavedReply(reply), JSON.stringify(reply))

    return reply
  }

  return {
    ...session,
    mac,
    host,
    at,
    volume,
    asked,
    ai,
    root,
    sent,
    command,
    /** What the Bot does, as its list of steps. */
    async bot(steps: object[], turn = 'turn', messageId?: string) {
      const id = `bot-${String(++count)}`
      const planned = host.plannedFor(turn, messageId)
      const work = readWorkSteps(steps)!

      session.steps.start(session.controller.grant()!, turn, id, work, 1, messageId, planned)

      return session.steps.wait(id, 20_000)
    },
    async state() {
      const reply = await command({ type: 'state' })

      assert.ok(reply.ok)

      return reply.state
    },
    async over() {
      while (host.bar()?.state === 'running') await new Promise((done) => setTimeout(done, 20))
      await new Promise((done) => setTimeout(done, 20))
    },
    file: async () => join(root, (await readdir(root))[0]!),
  }
}

const open = (app: string): SavedStep => ({ action: 'open_app', app })
const note = { action: 'type', role: 'AXTextArea', text: 'Feito hoje' }
const why = (reply: SavedReply) => (reply.ok ? null : reply.problem)

test('what the Bot did is saved with a sentence and done again with its name alone', async () => {
  const { bot, host, mac, state, over } = await rig()

  await bot([open('Notes'), note, open('Messenger')])
  assert.equal(await host.hears('bom dia'), null)
  assert.deepEqual(await host.hears('salve isso como bom dia'), {
    handled: true,
    ok: true,
    intent: 'control',
  })
  const saved = await state()

  assert.equal(saved.card?.kind, 'saved')
  assert.deepEqual(
    saved.list.map(({ name, steps }) => [name, steps.length]),
    [['bom dia', 3]],
  )
  mac.acted.length = 0
  mac.windows.Notes!.controls[0]!.value = ''
  for (let round = 0; round < 3; round++) {
    assert.equal((await host.hears('Bom dia!'))?.handled, true)
    await over()
  }
  assert.deepEqual(
    mac.acted.filter((what) => what.startsWith('open:')),
    Array(3).fill(['open:com.apple.Notes', 'open:test.messenger']).flat(),
  )
  assert.equal(mac.windows.Notes!.controls[0]!.value, 'Feito hoje')
  assert.equal(host.bar()?.state, 'done')
  assert.equal((await state()).card, null)
})

test('a request named in advance runs nothing until its name is said', async () => {
  const { host, mac, volume, state, over } = await rig()

  await host.hears('quando eu disser modo foco, abra o Notes, abaixar o volume e abra o Messenger')
  assert.deepEqual(mac.acted, [])
  assert.equal((await state()).list[0]?.steps.length, 3)
  await host.hears('modo foco')
  await over()
  assert.deepEqual(mac.acted, ['open:com.apple.Notes', 'open:test.messenger'])
  assert.deepEqual(volume, ['down'])
})

test('a saved request never refuses the next one the Bot asks for', async () => {
  const { bot, host, over } = await rig()

  await host.hears('quando eu disser modo foco, abra o Notes')
  await host.hears('modo foco')
  await over()
  assert.equal((await bot([open('Messenger')], 'later'))?.status, 'done')
})

test('a pause in the middle holds it, and continuing ends it', async () => {
  const { host, mac, work, over } = await rig((mac) => {
    mac.actMs = 60
  })

  await host.hears('quando eu disser modo foco, abra o Notes, abra o Messenger e abra o Notes')
  await host.hears('modo foco')
  while (!mac.acted.length) await new Promise((done) => setTimeout(done, 5))
  work.pause()
  await new Promise((done) => setTimeout(done, 1500))
  const held = mac.acted.length

  assert.ok(held < 3)
  assert.equal(host.bar()?.state, 'running')
  assert.equal(await work.resume(), true)
  await over()
  assert.equal(host.bar()?.state, 'done')
})

test('cancel ends it, and nothing else is done', async () => {
  const { host, mac, over } = await rig((mac) => {
    mac.actMs = 60
  })

  await host.hears('quando eu disser modo foco, abra o Notes, abra o Messenger e abra o Notes')
  await host.hears('modo foco')
  while (!mac.acted.length) await new Promise((done) => setTimeout(done, 5))
  assert.equal((await host.hears('cancela'))?.handled, true)
  await over()
  assert.ok(mac.acted.length < 3)
  assert.equal(host.bar(), null)
})

test('a button that is gone stops it, clicks nothing else and says where', async () => {
  const { bot, host, mac, state, over } = await rig((mac) => {
    mac.windows.Notes!.controls.push({ role: 'AXButton', label: 'Vendas' })
  })

  await bot([
    open('Notes'),
    { action: 'click', role: 'AXButton', label: 'Vendas' },
    open('Messenger'),
  ])
  await host.hears('salve isso como vendas do dia')
  mac.windows.Notes!.controls[1]!.label = 'Receita'
  mac.acted.length = 0
  await host.hears('vendas do dia')
  await over()
  const { card } = await state()

  assert.ok(card?.kind === 'stopped')
  assert.deepEqual([card.at, card.reason], [1, 'missing'])
  assert.deepEqual(mac.acted, ['open:com.apple.Notes'])
})

const toBia = [
  open('Messenger'),
  { action: 'type', role: 'AXTextField', label: 'Message', text: 'Oi' },
  { action: 'click', role: 'AXButton', label: 'Deliver', ends: 'send', what: 'message', to: 'Bia' },
]

test('what pays, deletes or goes to nobody known is not saved, nor the request around it', async () => {
  for (const last of [
    { action: 'click', role: 'AXButton', label: 'Pay $50', ends: 'send', what: 'form' },
    {
      action: 'click',
      role: 'AXButton',
      label: 'Delete',
      ends: 'send',
      what: 'message',
      to: 'Bia',
    },
    { action: 'click', role: 'AXButton', label: 'Deliver', ends: 'send', what: 'message' },
    {
      action: 'double_click',
      role: 'AXButton',
      label: 'Deliver',
      ends: 'send',
      what: 'message',
      to: 'Bia',
    },
  ]) {
    const { host, state } = await rig()

    host.recorder.job(readWorkSteps([...toBia.slice(0, 2), last])!, {
      status: 'done',
      steps: [0, 1, 2].map((index) => ({ index, status: 'done', ms: 1 })),
    } as unknown as WorkReport)
    host.recorder.job(readWorkSteps([open('Notes')])!, {
      status: 'done',
      steps: [{ index: 0, status: 'done', ms: 1 }],
    } as unknown as WorkReport)
    await host.hears('salve isso como oi bia')
    assert.deepEqual((await state()).card, { kind: 'refused', why: 'ends' }, last.label)
    assert.deepEqual((await state()).list, [])
  }
})

test('a link that counts is found with another count, and nothing else is', async () => {
  const counts = async (then: string[], role = 'AXLink') => {
    const { bot, host, mac, over, state } = await rig()
    const pressed: string[] = []
    const show = (labels: string[]) => {
      mac.windows.Notes!.controls = labels.map((label) => ({
        role,
        label,
        press: () => {
          pressed.push(label)
          mac.windows.Notes!.controls.push({ role: 'AXStaticText', label: 'Opened' })
        },
      }))
    }

    show(['Inbox (3)', 'Sent'])
    await bot([open('Notes'), { action: 'click', role, label: 'Inbox (3)' }])
    await host.hears('salve isso como caixa')
    assert.equal((await state()).list.length, 1)
    show(then)
    await host.hears('caixa')
    await over()
    const { card } = await state()

    return [pressed.slice(1), card?.kind === 'stopped' ? card.reason : null]
  }

  assert.deepEqual(await counts(['Inbox (5)', 'Sent']), [['Inbox (5)'], null])
  assert.deepEqual(await counts(['Inbox', 'Sent']), [['Inbox'], null])
  assert.deepEqual(await counts(['Inbox (5)', 'Inbox (7)']), [[], 'missing'])
  assert.deepEqual(await counts(['Outbox (3)', 'Sent']), [[], 'missing'])
  for (const other of ['Move Inbox', 'Approve Inbox', 'Inbox settings', 'Inbox (5) settings'])
    assert.deepEqual(await counts([other]), [[], 'missing'], other)
  // A number in the name of a file, or how many a button acts on, is not a count to ignore.
  for (const role of ['AXCell', 'AXButton'])
    assert.deepEqual(await counts(['Inbox (5)', 'Sent'], role), [[], 'missing'], role)
})

const press = (label: string) => ({ action: 'click', role: 'AXButton', label })

/** Notes with the button that was saved, and then the one that took its place. */
async function renamedRig(now = 'Receipts') {
  const made = await rig()
  const { bot, host, mac } = made
  const pressed: string[] = []
  const show = (...labels: string[]) => {
    mac.windows.Notes!.controls = labels.map((label) => ({
      role: 'AXButton',
      label,
      press: () => {
        pressed.push(label)
        mac.windows.Notes!.controls.push({ role: 'AXStaticText', label: 'After ' + label })
      },
    }))
  }

  show('Sales', 'Download')
  await bot([open('Notes'), press('Sales'), press('Download')], 'first')
  await host.hears('salve isso como vendas')
  show(now, 'Download')
  pressed.length = 0
  made.at.ai = true

  return { ...made, pressed }
}

test('the AI does the one step that was not found, the app the rest, and the new name is offered', async () => {
  const { ai, asked, bot, command, host, over, pressed, state } = await renamedRig()

  ai.does = async (messageId) => {
    assert.deepEqual([host.bar()?.help, host.bar()?.step], [true, 'Sales'])
    await bot([press('Receipts')], 'help', messageId)
  }
  await host.hears('vendas')
  await over()
  assert.deepEqual(pressed, ['Receipts', 'Download'])
  assert.equal(
    asked.join(),
    'Already done:\n1. Open Notes\nNot found, and the only step to do:\n2. Click Sales',
  )
  assert.equal(ai.forgot, 1)
  assert.deepEqual([host.bar()?.state, host.bar()?.help], ['done', true])
  const before = await state()

  assert.ok(before.card?.kind === 'renamed')
  assert.deepEqual([before.card.at, before.card.step], [1, press('Receipts')])
  assert.deepEqual(before.list[0]?.steps[1], press('Sales'))
  await command({ type: 'update' })
  assert.deepEqual((await state()).list[0]?.steps[1], press('Receipts'))
  await host.hears('vendas')
  await over()
  assert.equal(asked.length, 1)
  assert.deepEqual(pressed.slice(2), ['Receipts', 'Download'])
})

test('a request edited while the new name was offered is left as the person wrote it', async () => {
  const { ai, bot, command, host, over, state } = await renamedRig()

  ai.does = async (messageId) => {
    await bot([press('Receipts')], 'help', messageId)
  }
  await host.hears('vendas')
  await over()
  const saved = (await state()).list[0]!

  await command({
    type: 'save',
    id: saved.id,
    name: saved.name,
    steps: [{ step: saved.steps[0]! }],
  })
  const reply = await command({ type: 'update' })

  assert.ok(!reply.ok && reply.problem === 'nothing')
  assert.equal((await state()).list[0]?.steps.length, 1)
})

test('without the AI, or when it finds nothing, the request stops as before', async () => {
  for (const ai of [false, true]) {
    const { asked, at, host, over, pressed, state } = await renamedRig()

    at.ai = ai
    await host.hears('vendas')
    await over()
    const { card } = await state()

    assert.ok(card?.kind === 'stopped')
    assert.deepEqual([card.at, card.reason], [1, 'missing'])
    assert.equal(asked.length, ai ? 1 : 0)
    assert.deepEqual(pressed, [])
  }
})

test('a request with something still to send, or a text to write, is never passed on', async () => {
  const typing = { action: 'type', role: 'AXTextField', label: 'Nope', text: 'my words' } as const
  const send = {
    action: 'send',
    what: 'message',
    to: 'Bia',
    role: 'AXButton',
    label: 'Deliver',
  } as const

  for (const rest of [
    [press('Nope'), send],
    [
      press('Nope'),
      { action: 'type', role: 'AXSearchField', label: 'Find', text: 'Bia' },
      { action: 'keys', keys: 'return' },
    ],
    [typing],
  ] as SavedStep[][]) {
    const { asked, at, command, host, over, state } = await rig()

    at.ai = true
    await command({
      type: 'save',
      name: 'vendas',
      steps: [open('Messenger'), ...rest].map((step) => ({ step })),
    })
    assert.equal((await state()).list.length, 1)
    await host.hears('vendas')
    await over()
    assert.equal((await state()).card?.kind, 'stopped')
    assert.deepEqual(asked, [])
  }
})

test('the turn that helps sends nothing, then or later, and another turn still may', async () => {
  const { ai, bot, host, hold, mac, over } = await renamedRig()
  const asked = new Set<string>()
  const reasons: unknown[] = []
  const tryToSend = async (turn: string, messageId?: string) =>
    reasons.push((await bot(toBia, turn, messageId))?.steps.at(-1)?.reason)

  hold.subscribe((notice) => {
    if (notice) asked.add(notice.id)
  })
  ai.does = async (messageId) => {
    await tryToSend('help', messageId)
    // An older server does not say which message a turn answers.
    await tryToSend('unnamed')
  }
  await host.hears('vendas')
  await over()
  await tryToSend('help')
  assert.deepEqual(reasons, ['target_changed', 'target_changed', 'target_changed'])
  assert.deepEqual([mac.sent, asked.size], [[], 0])
  await tryToSend('other', randomUUID())
  assert.equal(mac.sent.length, 1)
})

test('help that only starts after it is over, from a queue or after a stop, does nothing', async () => {
  for (const ending of ['queued', 'stopped'])
    for (const late of [toBia, [press('Receipts')]]) {
      const { ai, bot, host, hold, mac, over, pressed } = await renamedRig()
      const asked = new Set<string>()
      const help = { message: '' }

      hold.subscribe((notice) => {
        if (notice) asked.add(notice.id)
      })
      ai.does = async (messageId) => {
        help.message = messageId
        if (ending === 'stopped') await new Promise(() => {})
      }
      await host.hears('vendas')
      if (ending === 'stopped') {
        while (!help.message) await new Promise((done) => setTimeout(done, 20))
        host.cut()
      }
      await over()
      await bot(late, 'late', help.message)
      assert.deepEqual([pressed, mac.sent, asked.size], [[], [], 0], ending)
    }
})

test('when the AI did more than the one step, the app does not go on', async () => {
  const { ai, bot, host, over, pressed, state } = await renamedRig()

  ai.does = async (messageId) => {
    await bot([press('Receipts')], 'help', messageId)
    await bot([press('Download')], 'help', messageId)
  }
  await host.hears('vendas')
  await over()
  const { card } = await state()

  assert.ok(card?.kind === 'stopped')
  assert.equal(card.reason, 'unsure')
  assert.deepEqual(pressed, ['Receipts', 'Download'])
})

test('a new name is offered only as the screen has it', async () => {
  const { ai, bot, host, over, pressed, state } = await renamedRig('Receipts of all clients')

  ai.does = async (messageId) => {
    await bot([press('Receipts')], 'help', messageId)
  }
  await host.hears('vendas')
  await over()
  assert.deepEqual(pressed, ['Receipts of all clients', 'Download'])
  assert.equal((await state()).card, null)
})

test('what the AI did and nobody could confirm is not done again', async () => {
  const { ai, bot, host, mac, over, state } = await renamedRig()

  ai.does = async (messageId) => {
    mac.windows.Notes!.controls[0]!.press = () => {}
    await bot([press('Receipts')], 'help', messageId)
  }
  await host.hears('vendas')
  await over()
  const { card } = await state()

  assert.ok(card?.kind === 'stopped')
  assert.equal(card.reason, 'unsure')
})

test('cancel also stops the AI', async () => {
  const { ai, host, over, pressed, state } = await renamedRig()

  ai.does = () => new Promise(() => {})
  await host.hears('vendas')
  while (!host.bar()?.help) await new Promise((done) => setTimeout(done, 20))
  host.cut()
  await over()
  assert.equal(ai.stopped, 1)
  assert.equal(host.bar(), null)
  assert.equal((await state()).card, null)
  assert.deepEqual(pressed, [])
})

test('a message is saved with who it is for, and asks each time it is sent again', async () => {
  const { bot, host, hold, mac, over, state } = await rig()
  const asked = new Set<string>()

  await bot(toBia)
  hold.subscribe((notice) => {
    if (notice) asked.add(notice.id)
  })
  await host.hears('salve isso como oi bia')
  assert.deepEqual((await state()).list[0]?.steps.at(-1), {
    action: 'send',
    what: 'message',
    to: 'Bia',
    role: 'AXButton',
    label: 'Deliver',
  })
  for (const times of [1, 2]) {
    await host.hears('oi bia')
    await over()
    assert.equal(asked.size, times)
    assert.equal(mac.sent.length, times + 1)
  }
  assert.equal((await state()).card, null)
})

test('a no to the question sends nothing and says so', async () => {
  const { bot, host, hold, mac, over, state } = await rig()

  await bot(toBia)
  await host.hears('salve isso como oi bia')
  hold.subscribe((notice) => {
    if (notice) hold.cancel(notice.id)
  })
  await host.hears('oi bia')
  await over()
  const { card } = await state()

  assert.ok(card?.kind === 'stopped')
  assert.deepEqual([card.at, card.reason], [2, 'refused'])
  assert.equal(mac.sent.length, 1)
})

test('a request edited to go to someone else sends nothing in the wrong conversation', async () => {
  const { bot, command, host, mac, over, state } = await rig()

  await bot(toBia)
  await host.hears('salve isso como oi bia')
  const saved = (await state()).list[0]!
  const last = saved.steps.at(-1)!
  const reply = await command({
    type: 'save',
    id: saved.id,
    name: saved.name,
    steps: [
      ...saved.steps.slice(0, -1).map((step) => ({ step })),
      { text: 'Enviar para Ana', was: last },
    ],
  })

  assert.ok(reply.ok)
  assert.deepEqual(reply.state.list[0]?.steps.at(-1), { ...last, to: 'Ana' })
  await host.hears('oi bia')
  await over()
  const { card } = await state()

  assert.ok(card?.kind === 'stopped')
  assert.equal(card.reason, 'missing')
  assert.equal(mac.sent.length, 1)
})

test('a send nobody could confirm ends the request and is not done again', async () => {
  const { bot, host, mac, over, state } = await rig()

  await bot(toBia)
  await host.hears('salve isso como oi bia')
  mac.windows.Messenger!.controls[1]!.press = () => mac.sent.push('attempt')
  await host.hears('oi bia')
  await over()
  const { card } = await state()

  assert.ok(card?.kind === 'stopped')
  assert.deepEqual([card.at, card.reason], [2, 'unsure'])
  assert.deepEqual(mac.sent.slice(1), ['attempt'])
})

test('something done outside the steps is never saved by half', async () => {
  const { bot, host, state } = await rig()

  await bot([open('Notes')])
  host.recorder.spoil('other')
  await bot([open('Messenger')])
  await host.hears('salve isso como bom dia')
  assert.deepEqual((await state()).card, { kind: 'refused', why: 'other' })
})

const SECRETS: [string | undefined, string][] = [
  ['Código', '482913'],
  ['Mensagem', '482913'],
  ['CVV', '123'],
  ['PIN', '4821'],
  ['Validade', '12/29'],
  ['Mensagem', 'Mar1a!2024'],
  ['Mensagem', 'contraseña: azul'],
  ['Mensagem', 'Passwort: blau'],
  ['Mensagem', 'mot de passe : bleu'],
  ['Mensagem', 'código 482913'],
  ['Mensagem', 'apple river stone cloud tiger lemon chair ocean piano green winter bread'],
  ['Mensagem', '4111 1111 1111 1111'],
  ['Mensagem', '529.982.247-25'],
  ['Mensagem', '123e4567-e89b-12d3-a456-426614174000'],
  [undefined, '4821'],
]

test('no secret reaches the disk, by the Bot, by the editor or as a name', async () => {
  const { host, command, file, state } = await rig()

  await host.hears('quando eu disser modo foco, abra o Notes')
  const { id } = (await state()).list[0]!

  for (const [label, text] of SECRETS) {
    const step: SavedStep = { action: 'type', role: 'AXTextField', ...(label && { label }), text }

    host.recorder.clear()
    host.recorder.add([step])
    await host.hears('salve isso como segredo meu')
    assert.equal(
      why(await command({ type: 'save', id, name: 'modo foco', steps: [{ step }] })),
      'secret',
      text,
    )
    assert.equal(
      why(
        await command({
          type: 'save',
          name: 'x y',
          steps: [{ text: `Escrever “${text}” em ${label ?? 'Código'}` }],
        }),
      ),
      'secret',
      text,
    )
  }
  for (const name of ['482913', 'Mar1a!2024'])
    assert.equal(
      why(await command({ type: 'save', name, steps: [{ step: open('Notes') }] })),
      'secret',
    )
  host.recorder.clear()
  host.recorder.add([{ action: 'open_url', url: 'https://lab.test/magic/9fK2xQ81LmZ0' }])
  const told = JSON.stringify(await state())
  const sealed = await readFile(await file())
  const opened = lock.open(sealed)

  assert.equal((await state()).list.length, 1)
  for (const [, text] of SECRETS) {
    assert.ok(!sealed.includes(text))
    // A short one is also part of what ids are made of.
    if (text.length > 5) assert.ok(!opened.includes(text) && !told.includes(text), text)
  }
  assert.ok(!told.includes('9fK2xQ81LmZ0'))
})

test('ordinary text is saved and comes back from the disk', async () => {
  const { command, root } = await rig()
  const steps: SavedStep[] = ['Bom dia, equipe!', 'ana.souza@lab.test', '31/12/2026'].map(
    (text, at) => ({
      action: 'type',
      role: 'AXTextField',
      label: ['Mensagem', 'Para', 'Data'][at]!,
      text,
    }),
  )

  assert.ok(
    (await command({ type: 'save', name: 'bom dia', steps: steps.map((step) => ({ step })) })).ok,
  )
  assert.deepEqual((await createSavedStore(root, () => lock).read('hub#ana')).list[0]?.steps, steps)
  assert.equal((await stat(root)).mode & 0o777, 0o700)
  assert.equal((await stat(join(root, (await readdir(root))[0]!))).mode & 0o777, 0o600)
})

/** Notes with a control that answers for the person, saved by its name then. */
async function approvalRig(role: string, was: string, now: string[]) {
  const made = await rig()
  const { bot, host, hold, mac } = made
  const pressed: string[] = []
  const asked: unknown[] = []
  const show = (labels: string[]) => {
    mac.windows.Notes!.controls = labels.map((label) => ({
      role,
      label,
      press: () => {
        pressed.push(label)
        mac.windows.Notes!.controls.push({ role: 'AXStaticText', label: 'After ' + label })
      },
    }))
  }
  const seen = new Set<string>()

  hold.subscribe((notice) => {
    if (!notice || seen.has(notice.id)) return
    seen.add(notice.id)
    asked.push([notice.kind, notice.to])
  })
  show([was])
  await bot([open('Notes'), { action: 'click', role, label: was }])
  assert.deepEqual([pressed, asked], [[was], []], 'the Bot itself works as before')
  await host.hears('salve isso como ponto')
  show(now)
  pressed.length = 0

  return { ...made, pressed, questions: asked, show }
}

test('what answers for the person asks every time, by its name on the screen now', async () => {
  for (const role of ['AXButton', 'AXLink', 'AXRadioButton', 'AXTab', 'AXCheckBox'])
    for (const [was, now] of [
      ['Aprovar', 'Aprovar'],
      ['Aprovar (3)', 'Aprovar (8)'],
      ['Aprovar', 'Aprovar (8)'],
      ['Decline', 'Decline'],
    ] as const) {
      const { questions, host, over, pressed, show, state } = await approvalRig(role, was, [now])

      for (const times of [1, 2]) {
        show([now, 'Other'])
        await host.hears('ponto')
        await over()
        assert.deepEqual(questions, Array(times).fill(['approve', now]), `${role} ${was}`)
        assert.deepEqual(pressed, Array(times).fill(now), `${role} ${was}`)
      }
      assert.equal((await state()).card, null)
    }
})

test('a button with another count is asked about with no error left from the first look', async () => {
  const found = await approvalRig('AXButton', 'Aprovar (3)', ['Aprovar (4)'])
  const { controller, owner } = found
  const atQuestion: unknown[] = []

  found.hold.subscribe((notice) => notice && atQuestion.push(controller.snapshot(owner)?.state))
  await found.host.hears('ponto')
  await found.over()
  assert.ok(atQuestion.length > 0)
  assert.ok(
    atQuestion.every((state) => state === 'idle'),
    String(atQuestion),
  )
  assert.deepEqual(found.pressed, ['Aprovar (4)'])

  // Nothing to press the second time either, or a button that is gone by then: the error stays.
  for (const now of [['Other'], ['Aprovar (4)']]) {
    const lost = await approvalRig('AXButton', 'Aprovar (3)', now)

    lost.hold.subscribe((notice) => notice && lost.show(['Other']))
    await lost.host.hears('ponto')
    await lost.over()
    assert.equal(lost.controller.snapshot(lost.owner)?.state, 'error', now[0])
    assert.deepEqual(lost.pressed, [])
  }
})

test('a no, two alike or another name by the time of the yes approves nothing', async () => {
  const refused = await approvalRig('AXButton', 'Aprovar', ['Aprovar (8)'])

  refused.hold.subscribe((notice) => notice && refused.hold.cancel(notice.id))
  await refused.host.hears('ponto')
  await refused.over()
  const { card } = await refused.state()

  assert.ok(card?.kind === 'stopped')
  assert.equal(card.reason, 'refused')
  assert.deepEqual(refused.pressed, [])

  const twice = await approvalRig('AXButton', 'Aprovar', ['Aprovar Ana', 'Aprovar Bia'])

  await twice.host.hears('ponto')
  await twice.over()
  assert.deepEqual([twice.questions, twice.pressed], [[], []])

  const moved = await approvalRig('AXButton', 'Aprovar', ['Aprovar (8)'])

  moved.hold.subscribe((notice) => notice && moved.show(['Aprovar (9)']))
  await moved.host.hears('ponto')
  await moved.over()
  assert.deepEqual(moved.pressed, [])
  assert.equal((await moved.state()).card?.kind, 'stopped')
})

test('the AI that helps approves nothing, and is not asked with an approval to do', async () => {
  const { ai, bot, host, hold, over, pressed, state } = await renamedRig('Approve')
  let questions = 0

  hold.subscribe((notice) => {
    if (notice) questions++
  })
  ai.does = async (messageId) => {
    await bot([press('Approve')], 'help', messageId)
  }
  await host.hears('vendas')
  await over()
  assert.deepEqual([pressed, questions], [[], 0])
  assert.equal((await state()).card?.kind, 'stopped')

  const left = await rig()

  left.at.ai = true
  await left.command({
    type: 'save',
    name: 'ponto',
    steps: ([open('Notes'), press('Nope'), press('Approve')] as SavedStep[]).map((step) => ({
      step,
    })),
  })
  await left.host.hears('ponto')
  await left.over()
  assert.deepEqual(left.asked, [])
})

test('a file changed, cut or of another account runs nothing and is not written over', async () => {
  const good = await rig()

  await good.host.hears('quando eu disser modo foco, abra o Notes')
  const path = await good.file()
  const bytes = await readFile(path)
  const text = lock.open(bytes)
  const flipped = Buffer.from(bytes)

  flipped[40]! ^= 1
  const bad: [string, Buffer][] = [
    ['plain', Buffer.from(text)],
    ['cut', bytes.subarray(0, 32)],
    ['empty', Buffer.alloc(0)],
    ['a bit', flipped],
    ['another app', lock.seal(text.replace('Notes', 'Other'))],
    ['another account', lock.seal(text.replace('hub#ana', 'hub#bia'))],
  ]

  for (const [name, content] of bad) {
    await writeFile(path, content)
    assert.equal(await good.host.hears('modo foco'), null, name)
    assert.equal((await good.state()).vault, 'unreadable', name)
    await good.host.hears('quando eu disser outro foco, abra o Notes')
    assert.deepEqual((await good.state()).card, { kind: 'vault' }, name)
    assert.deepEqual(await readFile(path), content, name)
  }
  assert.deepEqual(good.mac.acted, [])
  assert.ok((await good.command({ type: 'startOver' })).ok)
  assert.deepEqual([(await good.state()).vault, (await good.state()).list], ['ready', []])
})

test('the list of one account is not seen from another', async () => {
  const { host, at, state } = await rig()

  await host.hears('quando eu disser modo foco, abra o Notes')
  at.account = 'hub#bia'
  assert.deepEqual([(await state()).list, (await state()).card], [[], null])
  assert.equal(await host.hears('modo foco'), null)
  at.account = 'hub#ana'
  assert.deepEqual((await state()).list[0]?.steps, [open('Notes')])
  assert.ok(await host.hears('modo foco'))
})

test('a request with a step the person had to do in a protected app is not saved without it', async () => {
  const { bot, host, mac, state } = await rig()

  await bot([open('Notes')])
  mac.unknown = 1
  const refused = await bot([note])

  assert.equal(refused?.steps.at(-1)?.reason, 'protected_app')
  await bot([open('Messenger')])
  await host.hears('salve isso como bom dia')
  assert.deepEqual(
    [(await state()).list, (await state()).card],
    [[], { kind: 'refused', why: 'other' }],
  )
})

test('with no password vault nothing is saved, and the card says so', async () => {
  const { host, state, root } = await rig(undefined, null)

  await host.hears('quando eu disser modo foco, abra o Notes')
  const now = await state()

  assert.deepEqual([now.vault, now.list, now.card], ['none', [], { kind: 'vault' }])
  await assert.rejects(readdir(root))
})

test('a name that is taken asks first, and a command is refused as a name', async () => {
  const { bot, host, command, state } = await rig()

  await host.hears('quando eu disser modo foco, abra o Notes')
  await bot([open('Messenger')])
  await host.hears('salve isso como Modo Foco')
  assert.equal((await state()).card?.kind, 'taken')
  assert.deepEqual((await state()).list[0]?.steps, [open('Notes')])
  assert.ok((await command({ type: 'replace' })).ok)
  assert.deepEqual(
    (await state()).list.map(({ name, steps }) => [name, steps]),
    [['modo foco', [open('Messenger')]]],
  )
  // The clock jumps here, and what nobody saved is forgotten.
  await bot([open('Messenger')], 'another')
  await host.hears('salve isso como pare')
  const { card } = await state()

  assert.ok(card?.kind === 'name' && card.problem === 'command')
  await command({ type: 'name', name: 'fim do dia' })
  assert.equal((await state()).list.length, 2)
})

test('erasing by what was said can be undone, and another request stays with the Bot', async () => {
  const { host, command, state } = await rig()

  await host.hears('quando eu disser modo foco, abra o Notes')
  assert.equal(await host.hears('apague o pedido 123'), null)
  await host.hears('apague o pedido salvo inexistente')
  assert.equal((await state()).card?.kind, 'missing')
  await host.hears('apague o pedido modo foco')
  const gone = await state()

  assert.deepEqual([gone.list, gone.card?.kind, gone.removed?.name], [[], 'removed', 'modo foco'])
  assert.ok((await command({ type: 'restore', id: gone.removed!.id })).ok)
  assert.equal((await state()).list[0]?.name, 'modo foco')
  assert.equal((await state()).removed, null)
})

test('the editor says which step it does not understand, and keeps what was not touched', async () => {
  const { command, state } = await rig()
  const first = await command({
    type: 'save',
    name: 'vendas',
    steps: [
      { text: 'abra o Notes' },
      { step: { action: 'click', role: 'AXLink', label: 'Vendas' } },
    ],
  })

  assert.ok(first.ok)
  const { id, steps } = first.state.list[0]!
  const failed = await command({
    type: 'save',
    id,
    name: 'vendas',
    steps: [{ step: steps[0]! }, { text: 'faça mágica', was: steps[1]! }],
  })

  assert.deepEqual(failed, { ok: false, problem: 'unclear', at: 1 })
  assert.equal(
    why(await command({ type: 'save', name: 'Vendas', steps: [{ step: steps[0]! }] })),
    'taken',
  )
  await command({
    type: 'save',
    id,
    name: 'receita',
    steps: [{ text: 'Clicar em Receita', was: steps[1]! }],
  })
  const { list } = await state()

  assert.deepEqual(list, [
    { id, name: 'receita', steps: [{ action: 'click', role: 'AXLink', label: 'Receita' }] },
  ])
})

test('it waits for what is being done, and off it hears nothing', async () => {
  const { host, at, mac, state, command, sent } = await rig()

  await host.hears('quando eu disser modo foco, abra o Notes')
  at.answering = true
  await host.hears('modo foco')
  assert.deepEqual([(await state()).card, mac.acted], [{ kind: 'busy' }, []])
  at.answering = false
  at.on = false
  assert.equal(await host.hears('modo foco'), null)
  const { id } = (await state()).list[0]!

  assert.equal(why(await command({ type: 'run', id })), 'off')
  assert.ok((await command({ type: 'remove', id })).ok)
  assert.equal(why(await command({ type: 'run', id: randomUUID() })), 'off')
  await new Promise((done) => setTimeout(done, 50))
  assert.ok(sent.length > 0 && sent.every(isSavedState))
})

test('a draft the person left in a message is never sent by a saved request', async () => {
  const { command, host, mac, over } = await rig((now) => {
    const messenger = now.windows.Messenger!

    messenger.controls[0]!.value = 'left here'
    messenger.key = (at, key) => {
      if (key === 'return') at.sent.push(String(messenger.controls[0]!.value))
    }
  })
  const reply = await command({
    type: 'save',
    name: 'modo foco',
    steps: [{ step: open('Messenger') }, { step: { action: 'keys', keys: 'return' } }],
  })

  assert.ok(!reply.ok && reply.problem === 'ends')
  await host.hears('modo foco')
  await over()
  assert.deepEqual(mac.sent, [])
})

test('a key on what answers for the person presses nothing', async () => {
  for (const keys of ['return', 'enter', 'space'])
    for (const label of ['Aprovar', 'Permitir', 'Excluir']) {
      const { command, host, mac, over, state } = await rig()
      const pressed: string[] = []

      mac.windows.Notes!.key = (_mac, key) => void pressed.push(key)
      mac.focusOf = () => ({ role: 'AXButton', label })
      await command({
        type: 'save',
        name: 'ponto',
        steps: [open('Notes'), { action: 'keys', keys } as SavedStep].map((step) => ({ step })),
      })
      await host.hears('ponto')
      await over()
      const { card } = await state()

      assert.deepEqual(pressed, [], `${keys} ${label}`)
      assert.ok(card?.kind === 'stopped')
      assert.equal(card.reason, 'yours')
    }
})

test('what answers for the person may take a moment to show, and is then asked about once', async () => {
  const made = await approvalRig('AXButton', 'Aprovar (3)', [])

  const notes = made.mac.windows.Notes!
  let looks = 0

  // The page is there and has nothing yet for the first looks.
  made.show([])
  const empty = notes.controls

  Object.defineProperty(notes, 'controls', {
    configurable: true,
    get() {
      if (++looks < 120) return empty
      Object.defineProperty(notes, 'controls', { value: empty, writable: true })
      made.show(['Aprovar (7)'])

      return notes.controls
    },
  })
  await made.host.hears('ponto')
  await made.over()
  assert.deepEqual(made.questions, [['approve', 'Aprovar (7)']])
  assert.deepEqual(made.pressed, ['Aprovar (7)'])
})

test('nothing is asked of a control that is not the only one, or has another name', async () => {
  const lines = Array.from({ length: 160 }, (_, at) => ({
    role: 'AXStaticText',
    label: `Line ${at}`,
    row: 1,
  }))

  for (const controls of [
    [
      { role: 'AXButton', label: 'Aceitar' },
      ...lines,
      { role: 'AXButton', label: 'Aceitar', row: 3 },
    ],
    [
      { role: 'AXButton', description: 'Aceitar' },
      { role: 'AXButton', label: 'Excluir' },
    ],
    [{ role: 'AXButton', label: 'Não aceitar' }],
    [{ role: 'AXButton', label: 'Aceitar e excluir conta' }],
  ]) {
    const made = await approvalRig('AXButton', 'Aceitar', [])

    made.mac.windows.Notes!.controls = controls.map((control) => ({
      ...control,
      press: () => void made.pressed.push(('label' in control && control.label) || '?'),
    }))
    await made.host.hears('ponto')
    await made.over()
    assert.deepEqual([made.questions, made.pressed], [[], []])
    assert.equal((await made.state()).card?.kind, 'stopped')
  }
})
