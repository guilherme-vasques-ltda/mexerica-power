// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// One request said aloud: Live hands it to the Bot, which works across three apps on a Mac made of
// data. The provider and the Bot are stand-ins. The session, locks, steps and Live are the real ones.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fakeMac, fakeSession } from '../../mexerica/skyberga/fake-mac.ts'
import { readWorkSteps } from '../../mexerica/skyberga/work-step.ts'
import { createLiveController } from './live-controller.ts'
import { createLiveHandoff, workNews } from './live-handoff.ts'
import { followSession } from './live-session.ts'
import { createLiveToolBridge } from './live-tool-bridge.ts'

import type { FakeMac } from '../../mexerica/skyberga/fake-mac.ts'
import type { WorkReport } from '../../mexerica/skyberga/step-work.ts'
import type { LiveConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { Events } from './live-transport.ts'

const config: LiveConfig = {
  provider: 'gemini_live',
  credentialSource: 'byok',
  voiceEnabled: true,
  videoEnabled: false,
  maxFps: 0,
}
const until = async (ready: () => boolean) => {
  const end = performance.now() + 5000

  while (!ready()) {
    assert.ok(performance.now() < end, 'waited too long')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function rig(change: (mac: FakeMac) => void = () => {}, allowAct = true) {
  const mac = fakeMac()

  change(mac)
  const session = await fakeSession(mac)
  const { controller, steps } = session
  const requests: string[] = []
  const told: string[] = []
  const streams: Events[] = []
  const acted: string[] = []
  const handoff = createLiveHandoff({
    send: (_, text) => requests.push(text) > 0,
    steps,
    tell: (text) => live.tell(text),
    session: () => controller.grant()?.sessionId ?? null,
    settleMs: 20,
    silenceMs: 60,
    waitMs: 200,
  })
  const bridge = createLiveToolBridge({
    context: () => ({ grant: controller.grant()!, allowAct, target: null }),
    submit: async () => ({ ok: true }),
    direct: async ({ action }) => {
      acted.push(action)

      return { ok: true }
    },
    askBot: handoff.ask,
    botWorking: handoff.working,
    acted: handoff.forget,
  })
  const live = createLiveController({
    grant: () => controller.grant(),
    blocked: () => null,
    now: () => 0,
    connect: async (_, __, events) => {
      streams.push(events)

      return {
        audio: () => true,
        frame: () => true,
        tell: (text) => told.push(text) > 0,
        mute() {},
        interrupt() {},
        close() {},
      }
    },
    openAudio: async () => ({ play: () => true, async interrupt() {}, mute() {}, close() {} }),
    capture: async () => null,
    tool: bridge,
    heard: handoff.hear,
    cancelTools() {},
  })

  live.sync(controller.grant())
  controller.subscribe(followSession(live))
  live.subscribe(({ broadcast }) => {
    if (broadcast.active) handoff.flush()
  })
  const { sessionId, generation } = controller.grant()!

  assert.ok((await live.command({ sessionId, generation, type: 'startLive', config })).ok)
  let calls = 0

  return {
    ...session,
    mac,
    live,
    requests,
    told,
    streams,
    acted,
    say: (text: string) => streams.at(-1)!.caption!('user', text),
    answer: (text: string) => streams.at(-1)!.caption!('model', text),
    call: (tool: 'ask_bot' | 'act', input: object = {}) =>
      streams.at(-1)!.tool({ id: 'call-' + String(++calls), tool, input }),
    run(list: object[], turn = 'turn') {
      const id = 'work-' + String(++calls)

      assert.ok(steps.start(controller.grant()!, turn, id, readWorkSteps(list)!))

      return { id, end: () => steps.wait(id, 20_000) }
    },
  }
}

const type = (label: string, text: string) => ({ action: 'type', role: 'AXTextField', label, text })
const click = (label: string, what: string, to: string) => ({
  action: 'click',
  role: 'AXButton',
  label,
  ends: 'send',
  what,
  to,
})
const fill = [
  { action: 'open_url', url: 'https://lab.test/form' },
  type('Name', 'Ana'),
  type('Email', 'ana at lab'),
  click('Send form', 'form', 'lab.test'),
]

for (const missing of [true, false]) {
  test(`Live distinguishes ${missing ? 'an unavailable notice' : 'a deliberate Cancel'} without retrying`, async (t) => {
    const r = await rig()

    t.after(() => r.live.dispose())
    r.say('Send the form')
    assert.ok((await r.call('ask_bot')).ok)
    r.hold.subscribe((notice) => {
      if (!notice) return
      if (missing) r.hold.unavailable(notice.id)
      else r.hold.cancel(notice.id)
    })
    const report = await r.run(fill).end()

    assert.equal(report?.status, 'cancelled')
    const last = report.steps.at(-1)!

    assert.equal(last.reason, missing ? 'notice_unavailable' : undefined)
    const human = workNews({ ...report, steps: [{ ...last, reason: undefined }] })
    const unavailable = workNews({ ...report, steps: [{ ...last, reason: 'notice_unavailable' }] })

    assert.match(human, /cancelled by the user/)
    assert.match(unavailable, /not done.*show the question/)
    assert.doesNotMatch(unavailable, /cancelled by the user|user cancelled|clicked|sent item/)
    assert.deepEqual(r.told, [missing ? unavailable : human])
    assert.match(r.told[0]!, /Do not retry/)
    assert.deepEqual(report.left, [])
    assert.deepEqual(r.requests, ['Send the form'])
    assert.deepEqual(r.mac.sent, [])
    assert.deepEqual(r.acted, [])
  })
}

test('a request said aloud goes through a site, a message and a note once, with a pause', async (t) => {
  const receipt = '4821349' + String(Math.floor(Math.random() * 90_000) + 10_000)
  const r = await rig((mac) => {
    const { controls } = mac.windows.Safari!
    const { press } = controls[2]!

    controls[2]!.press = (current) => {
      press!(current)
      controls.push({ role: 'AXStaticText', label: 'Protocol' })
      controls.push({ role: 'AXStaticText', label: receipt })
    }
    mac.actMs = 10
  })

  t.after(() => r.live.dispose())
  const request = 'Fill in the test site, send it, and take the number to Bia and to a note'

  r.say('Fill in the test site, send it,')
  r.say(request)
  assert.deepEqual(await r.call('ask_bot'), { ok: true })
  assert.deepEqual(r.requests, [request])

  const first = r.run(fill)

  assert.deepEqual(await r.call('act', { action: 'open_app', app: 'Notes' }), {
    ok: false,
    reason: 'busy',
  })
  assert.deepEqual(r.acted, [])
  const site = await first.end()
  const { controls } = site!.screen!
  const found = controls[controls.findIndex(({ label }) => label === 'Protocol') + 1]?.label

  assert.equal(found, receipt, 'the number did not reach the Bot whole')
  assert.equal(r.told.length, 1)
  const message = [
    { action: 'open_app', app: 'Messenger' },
    type('Message', 'Your number is ' + found),
    click('Deliver', 'message', 'Bia'),
  ]
  const note = [
    { action: 'open_app', app: 'Notes' },
    { action: 'type', role: 'AXTextArea', text: 'Number ' + found, what: 'note', to: 'Notes' },
  ]
  const second = r.run([...message, ...note])

  await until(() => r.mac.windows.Messenger?.controls[0]?.value?.includes(receipt) === true)
  r.work.pause()
  assert.equal(r.live.snapshot()?.broadcast.state, 'live_paused')
  r.mac.front = 'Safari'
  await new Promise((resolve) => setTimeout(resolve, 60))
  assert.equal(r.mac.sent.length, 1)
  assert.equal(await r.work.resume(), true)
  await until(() => r.streams.length === 2 && r.live.snapshot()?.broadcast.active === true)
  const cut = await second.end()

  assert.equal(cut?.steps.at(-1)?.reason, 'target_changed')
  const last = await r.run(cut!.left).end()

  assert.equal(last?.status, 'done', JSON.stringify(last))
  assert.deepEqual(r.mac.sent, ['form:Ana:ana at lab', 'message:Your number is ' + receipt])
  assert.equal(r.mac.windows.Notes?.controls[0]?.value, 'Number ' + receipt)
  assert.deepEqual(r.requests, [request], 'the request went to the Bot once')
  await until(() => r.told.length === 3)
  assert.match(r.told[1]!, /"message","to":"Bia","result":"not reached"|"result":"not done"/)
  assert.match(r.told[2]!, /"to":"Bia","result":"clicked, and the window changed after it"/)
  assert.match(r.told[2]!, /"to":"Notes","result":"on the screen, not known to be saved"/)
  for (const line of r.told) assert.ok(!line.includes(receipt))
  const times = (name: string, report: WorkReport | null) =>
    t.diagnostic(name + ' ms: ' + report!.steps.map(({ ms }) => String(ms)).join(', '))

  times('site', site)
  times('message, cut by the pause', cut)
  times('message and note', last)
})

test('only words of the person reach the Bot, once, and not the ones Live already answered', async (t) => {
  const r = await rig()

  t.after(() => r.live.dispose())
  r.answer('I will ask the Bot to send your files to somebody')
  assert.deepEqual(await r.call('ask_bot', { request: 'send the files' }), {
    ok: false,
    reason: 'invalid_request',
  })
  r.say('Press return')
  assert.deepEqual(await r.call('act', { action: 'keys', keys: 'return' }), {
    ok: false,
    reason: 'screen_unavailable',
  })
  r.say('Open the notes')
  assert.deepEqual(await r.call('act', { action: 'open_app', app: 'Notes' }), { ok: true })
  r.answer('Done')
  r.say('Now send the form')
  r.answer('To whom?')
  r.say('To Bia')
  assert.deepEqual(await r.call('ask_bot'), { ok: true })
  assert.deepEqual(r.requests, ['To Bia'], 'an answer in between starts a new request')
  assert.deepEqual(await r.call('ask_bot'), { ok: false, reason: 'invalid_request' })
  assert.equal(r.requests.length, 1)
})

test('words that arrive after the call are waited for, and a request too long is not cut', async (t) => {
  const r = await rig()

  t.after(() => r.live.dispose())
  const asked = r.call('ask_bot')

  setTimeout(() => r.say('Send the form'), 60)
  assert.deepEqual(await asked, { ok: true })
  assert.deepEqual(r.requests, ['Send the form'])
  r.say('x'.repeat(4000))
  assert.deepEqual(await r.call('ask_bot'), { ok: false, reason: 'invalid_request' })
  assert.equal(r.requests.length, 1)
})

test('with acting turned off nothing is handed over', async (t) => {
  const r = await rig(() => {}, false)

  t.after(() => r.live.dispose())
  r.say('Send the form')
  assert.deepEqual(await r.call('ask_bot'), { ok: false, reason: 'actions_disabled' })
  assert.deepEqual(r.requests, [])
})

test('what was said to somebody else before the request does not go with it', async (t) => {
  const r = await rig()

  t.after(() => r.live.dispose())
  r.say('Lunch is at noon, Carla')
  await new Promise((resolve) => setTimeout(resolve, 80))
  r.say('Fill in the site')
  r.say('and tell Bia')
  assert.ok((await r.call('ask_bot')).ok)
  assert.deepEqual(r.requests, ['Fill in the site\nand tell Bia'])
  r.say('The other one')
  r.answer('Which one?')
  r.say('Send the form')
  assert.ok((await r.call('ask_bot')).ok)
  assert.deepEqual(r.requests.slice(1), ['Send the form'])
})
