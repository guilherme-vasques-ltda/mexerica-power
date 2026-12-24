// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'
import type { Hold } from './hold.ts'
import type { DraftCheck } from './step-draft.ts'

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const text = 'Seu número é 482134967120'
const message = [
  { action: 'open_app', app: 'Messenger' },
  { action: 'type', role: 'AXTextField', label: 'Message', text },
  { action: 'click', role: 'AXButton', label: 'Deliver', ends: 'send', what: 'message', to: 'Bia' },
  { action: 'open_app', app: 'Notes' },
  { action: 'type', role: 'AXTextArea', text },
]

async function paused(change = 'none') {
  const mac = fakeMac()
  const chat = mac.windows.Messenger!
  const field = chat.controls[0]!
  const verified: DraftCheck[] = []
  const notices = new Set<string>()
  let returns = 0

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
    verified.push(draft)

    return draft.text === hash(field.value ?? '') && draft.title === hash(chat.title)
  }
  const { controller, steps, work, hold } = await fakeSession(mac, { holdMs: 140 })
  const countdown = new Promise<Hold>((resolve) => {
    hold.subscribe((value) => {
      if (!value) return
      notices.add(value.id)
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
  mac.front = 'Safari'
  if (change === 'recipient') chat.title = 'Caio - Messenger'
  if (change === 'content') chat.controls.push({ role: 'AXStaticText', label: 'New message' })
  if (change === 'draft') field.value = 'Something else'
  if (change === 'stop') work.stop()
  await pause(180)
  assert.deepEqual(mac.sent, [])
  if (change !== 'stop') assert.equal(await work.resume(), true)
  const report = await steps.wait('work', 12_000)

  const replay = async (list: object[]) => {
    steps.start(controller.grant()!, 'request', 'remaining', readWorkSteps(list)!)

    return steps.wait('remaining', 12_000)
  }

  return { report, mac, notices, verified, returns, replay }
}

test('Continue returns through the running app, proves the draft, counts again and finishes once', async () => {
  const { report, mac, notices, verified, returns } = await paused()

  assert.equal(report?.status, 'done', JSON.stringify(report))
  assert.equal(returns, 1)
  assert.equal(notices.size, 2)
  assert.equal(verified.length, 1)
  assert.equal(verified[0]?.text, hash(text))
  assert.equal(verified[0]?.identity.title, hash('Message'))
  assert.ok(!JSON.stringify(verified).includes(text))
  assert.ok(!JSON.stringify(report).includes(hash(text)))
  assert.equal(mac.acted.filter((v) => v === 'Messenger:type_text:Message').length, 1)
  assert.deepEqual(mac.sent, ['message:' + text])
  assert.equal(mac.windows.Notes!.controls[0]!.value, text)
})

for (const change of ['recipient', 'content', 'closed', 'stop', 'draft']) {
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

test('a Bot cannot supply its own proof for a button or a key', () => {
  const draft = { title: hash('Bia - Messenger'), text: hash(text) }

  assert.equal(readWorkSteps([{ ...message[2], draft }]), null)
  assert.equal(readWorkSteps([{ action: 'keys', keys: 'return', to: 'Bia', draft }]), null)
})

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
