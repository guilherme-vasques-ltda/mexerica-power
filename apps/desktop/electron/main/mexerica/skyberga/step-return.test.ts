// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { HOLD_MS } from './hold.ts'
import { readWorkSteps } from './work-step.ts'
import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'

import type { Hold } from './hold.ts'
import type { DraftCheck } from './step-draft.ts'

jumpClock()
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const text = 'Seu número é 482134967120'
const message = [
  { action: 'open_app', app: 'Messenger' },
  { action: 'type', role: 'AXTextField', label: 'Message', text },
  { action: 'click', role: 'AXButton', label: 'Deliver', ends: 'send', what: 'message', to: 'Bia' },
  { action: 'open_app', app: 'Notes' },
  { action: 'type', role: 'AXTextArea', text },
]

async function paused(change = 'none', stay = false, holdMs = 140) {
  const mac = fakeMac()
  const chat = mac.windows.Messenger!
  const field = chat.controls[0]!
  const verified: DraftCheck[] = []
  const notices = new Set<string>()
  const seconds = new Set<number>()
  let returns = 0
  let lastCheck = 0

  mac.knownWindow = (target) => {
    returns++
    assert.equal(target.appPid, chat.pid)
    assert.equal(target.windowId, chat.id)
    if (change === 'closed') return null

    return {
      appPid: chat.pid,
      windowId: chat.id,
      bundleId: chat.bundle,
      identity: 'window-' + String(chat.id) + ':' + chat.title,
    }
  }
  mac.checkDraft = (draft) => {
    lastCheck = performance.now()
    verified.push(draft)

    return draft.text === hash(field.value ?? '') && draft.title === hash(chat.title)
  }
  mac.readsNoFields = change === 'no reading'
  const { controller, steps, work, hold } = await fakeSession(mac, { holdMs })
  const countdown = new Promise<Hold>((resolve) => {
    hold.subscribe((value) => {
      if (!value) return
      notices.add(value.id)
      if (notices.size === 2) {
        seconds.add(value.seconds)
        if (change === 'during') field.value = 'Changed while counting'
      }
      resolve(value)
    })
  })

  steps.start(controller.grant()!, 'request', 'work', readWorkSteps(message)!)
  const notice = await countdown

  assert.equal(notice.to, 'Bia')
  work.pause()
  await pause(50)
  assert.equal(hold.current(), null)
  assert.equal(steps.current()?.status, 'paused')
  assert.equal(field.value, text)
  if (!stay) mac.front = 'Safari'
  if (change === 'recipient') chat.title = 'Caio - Messenger'
  if (change === 'content') chat.controls.push({ role: 'AXStaticText', label: 'New message' })
  if (change === 'draft') field.value = 'Something else'
  if (change === 'stop') work.stop()
  await pause(180)
  assert.deepEqual(mac.sent, [])
  const resumed = performance.now()

  if (change !== 'stop') assert.equal(await work.resume(), true)
  const report = await steps.wait('work', 12_000)
  let tries = 0

  const replay = async (list: object[]) => {
    const id = 'remaining-' + String(++tries)

    steps.start(controller.grant()!, 'request', id, readWorkSteps(list)!)

    return steps.wait(id, 12_000)
  }

  return { report, mac, notices, seconds, verified, returns, replay, elapsed: lastCheck - resumed }
}

test('Continue returns through the running app, proves the draft, counts again and finishes once', async () => {
  const { report, mac, notices, verified, returns, seconds, elapsed } = await paused(
    'none',
    false,
    HOLD_MS,
  )

  assert.equal(report?.status, 'done', JSON.stringify(report))
  assert.equal(returns, 1)
  assert.equal(notices.size, 2)
  assert.deepEqual([...seconds], [3, 2, 1])
  assert.ok(elapsed >= HOLD_MS)
  assert.equal(verified.length, 2)
  assert.deepEqual(verified[0], verified[1])
  assert.equal(verified[0]?.text, hash(text))
  assert.equal(verified[0]?.identity.title, hash('Message'))
  assert.ok(!JSON.stringify(verified).includes(text))
  assert.ok(!JSON.stringify(report).includes(hash(text)))
  assert.equal(mac.acted.filter((v) => v === 'Messenger:type_text:Message').length, 1)
  assert.deepEqual(mac.sent, ['message:' + text])
  assert.equal(mac.windows.Notes!.controls[0]!.value, text)
})

for (const change of ['recipient', 'content', 'closed', 'stop', 'draft', 'no reading']) {
  test(`no pending send after ${change} while the person looks at another app`, async () => {
    const { report, mac, notices, verified, returns } = await paused(change)

    assert.notEqual(report?.status, 'done')
    assert.deepEqual(mac.sent, [])
    assert.equal(mac.windows.Notes!.controls[0]!.value, undefined)
    if (change === 'draft') {
      assert.ok(verified.length > 0)
      assert.ok(verified.every((proof) => proof.text === hash(text)))
    } else {
      assert.equal(notices.size, 1)
      assert.equal(verified.length, 0)
    }
    if (change === 'stop') {
      assert.equal(returns, 0)
      assert.equal(report?.status, 'stopped')
    }
    if (change === 'recipient' || change === 'closed') assert.equal(mac.front, 'Safari')
  })
}

test('the remaining list cannot send an edited draft after the first work ended', async () => {
  const { report, mac, replay } = await paused('draft')

  assert.equal(report?.status, 'failed')
  assert.deepEqual(mac.sent, [])
  const next = await replay(report.left)

  assert.notEqual(next?.status, 'done')
  assert.deepEqual(mac.sent, [])
  assert.equal(mac.windows.Notes!.controls[0]!.value, undefined)
})

for (const stay of [true, false]) {
  test(`editing a paused draft ${stay ? 'in front' : 'behind another app'} stops before another notice`, async () => {
    const { report, mac, notices, replay, verified } = await paused('draft', stay)

    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.equal(notices.size, 1)
    assert.ok(report?.left.length)
    const next = await replay(report.left)
    const key = await replay([{ action: 'keys', keys: 'return', what: 'message', to: 'Bia' }])

    assert.equal(next?.steps.at(-1)?.reason, 'target_changed')
    assert.equal(key?.steps.at(-1)?.reason, 'target_changed')
    assert.equal(verified.length, 3)
    assert.ok(verified.every((proof) => proof.text === hash(text)))
    assert.equal(notices.size, 1)
    assert.deepEqual(mac.sent, [])
    assert.equal(mac.windows.Notes!.controls[0]?.value, undefined)
  })
}

test('changing the draft while the new countdown runs still reaches the final veto', async () => {
  const { report, mac, notices, verified } = await paused('during')

  assert.equal(notices.size, 2)
  assert.ok(verified.length >= 2)
  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(mac.sent, [])
})

test('a Bot cannot supply its own proof for a button or a key', () => {
  const draft = { title: hash('Bia - Messenger'), text: hash(text) }

  assert.equal(readWorkSteps([{ ...message[2], draft }]), null)
  assert.equal(readWorkSteps([{ action: 'keys', keys: 'return', to: 'Bia', draft }]), null)
})

for (const scenario of [
  'same text',
  'changed text',
  'new window',
  'changed destination',
  'rewritten',
  'uncertain edit',
]) {
  test(`an edit followed by Return keeps its proof in the same request: ${scenario}`, async () => {
    const mac = fakeMac()
    const chat = mac.windows.Messenger!
    const field = chat.controls[0]!
    const { controller, steps, hold } = await fakeSession(mac)
    const notices = new Map<string, string>()
    let returns = 0

    const original = 'Sample draft'
    const edited = 'Revised draft'
    const edit = { action: 'keys', keys: 'shift+delete' }
    const enter = { action: 'keys', keys: 'return', to: 'Bia' }

    mac.checkDraft = (proof) =>
      proof.text === hash(field.value ?? '') && proof.title === hash(chat.title)
    chat.key = (desktop, keys) => {
      if (keys === 'shift+delete') {
        if (scenario === 'changed text' || scenario === 'rewritten') field.value = edited
        else if (scenario !== 'uncertain edit') chat.file = 1
      } else {
        assert.equal(keys, 'return')
        returns++
        chat.controls[1]!.press!(desktop)
      }
    }
    hold.subscribe((notice) => {
      if (notice) notices.set(notice.id, notice.kind)
    })
    const run = (id: string, actions: object[]) => {
      steps.start(controller.grant()!, 'request', id, readWorkSteps(actions)!)

      return steps.wait(id, 12_000)
    }

    assert.equal(
      (await run('draft', [message[0]!, { ...message[1], text: original }]))?.status,
      'done',
    )
    if (scenario === 'uncertain edit') {
      assert.equal((await run('edit', [edit]))?.steps.at(-1)?.status, 'unconfirmed')
      assert.equal((await run('again', [edit]))?.steps.at(-1)?.reason, 'already_handled')
      assert.equal((await run('send', [enter]))?.steps.at(-1)?.reason, 'target_changed')
      assert.equal(mac.acted.filter((act) => act === 'Messenger:shift+delete').length, 1)
      assert.deepEqual([...notices.values()], [])
      assert.equal(returns, 0)

      return
    }
    if (scenario === 'rewritten') {
      const result = await run('edit-and-send', [
        edit,
        { ...message[1], text: edited + ' final' },
        enter,
      ])

      assert.equal(result?.status, 'done')
      assert.deepEqual([...notices.values()], ['send'])
      assert.deepEqual(mac.sent, ['message:Revised draft final'])

      return
    }
    assert.equal((await run('edit', [edit]))?.status, 'done')
    assert.deepEqual([...notices.values()], [])
    if (scenario === 'new window') chat.id++
    if (scenario === 'changed destination') chat.title = 'Caio - Messenger'
    const result = await run('send', [enter])
    const blocked = scenario !== 'same text'

    assert.equal(result?.status, blocked ? 'failed' : 'done')
    if (blocked) assert.equal(result?.steps.at(-1)?.reason, 'target_changed')
    assert.deepEqual([...notices.values()], blocked ? [] : ['send'])
    assert.equal(returns, blocked ? 0 : 1)
  })
}

for (const incoming of [true, false]) {
  test(`Return with no changed control ${incoming ? 'stops on an incoming echo' : 'continues on a new marked display item'}`, async () => {
    const mac = fakeMac()
    let observed = false
    let presses = 0

    mac.displayed = () =>
      observed
        ? [
            {
              role: 'AXGroup',
              depth: 1,
              label: incoming ? 'Received' : 'Delivered',
              frame: { x: 10, y: 100, w: 440, h: 50 },
            },
            {
              role: 'AXStaticText',
              depth: 2,
              label: text,
              frame: { x: 20, y: 108, w: 340, h: 30 },
            },
          ]
        : []
    mac.windows.Messenger!.key = (_, key) => {
      assert.equal(key, 'return')
      presses++
      observed = true
    }
    const { controller, steps } = await fakeSession(mac)
    const send = [
      ...message.slice(0, 2),
      { action: 'keys', keys: 'return', what: 'message', to: 'Bia' },
    ]
    const run = (id: string, list: object[]) => {
      steps.start(controller.grant()!, 'request', id, readWorkSteps(list)!)

      return steps.wait(id, 12_000)
    }
    const first = await run('go', [...send, ...message.slice(3)])

    assert.equal(first?.status, incoming ? 'uncertain' : 'done')
    assert.equal(first.steps[2]?.sentItem, incoming ? undefined : true)
    assert.deepEqual(first.left, [])
    assert.equal(mac.windows.Notes!.controls[0]!.value, incoming ? undefined : text)
    assert.equal((await run('again', send))?.steps.at(-1)?.reason, 'already_handled')
    assert.equal(presses, 1)
  })
}

for (const key of [true, false]) {
  for (const edited of [true, false]) {
    test(`a later ${key ? 'Return' : 'click'} checks a ${edited ? 'changed' : 'matching'} draft`, async () => {
      const mac = fakeMac()
      const chat = mac.windows.Messenger!
      const field = chat.controls[0]!
      let checked = 0

      mac.checkDraft = (draft) => {
        checked++
        assert.equal(draft.text, hash(text))

        return hash(field.value ?? '') === draft.text
      }
      chat.key = () => {
        mac.sent.push('message:' + String(field.value))
        chat.controls.push({ role: 'AXStaticText', label: 'Sent: ' + String(field.value) })
      }
      const { controller, steps } = await fakeSession(mac)
      const run = (id: string, list: object[]) => {
        steps.start(controller.grant()!, 'request', id, readWorkSteps(list)!)

        return steps.wait(id, 12_000)
      }
      const first = await run('draft', message.slice(0, 2))

      assert.equal(first?.status, 'done')
      if (edited) field.value = 'Changed from outside the app'
      assert.equal((await run('read', []))?.status, 'done')
      const end = key ? { action: 'keys', keys: 'return', what: 'message', to: 'Bia' } : message[2]!
      const result = await run('send', [end])

      assert.ok(checked > 0)
      assert.equal(result?.status, edited ? 'failed' : 'done')
      assert.deepEqual(mac.sent, edited ? [] : ['message:' + text])
    })
  }
}
