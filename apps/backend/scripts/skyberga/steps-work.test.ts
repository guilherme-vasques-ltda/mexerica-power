// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Bot's own tool, whole: its handler, what crosses to the computer and back, and the session,
// locks and steps of the desktop, on a Mac made of data. The model is a stand-in that knows only
// what the tool answers. No service is called.
import { expect, test } from 'bun:test'

import { fakeMac, fakeSession } from '../../../desktop/electron/main/mexerica/skyberga/fake-mac.ts'
import { desktopRequest } from '../../../desktop/electron/main/mexerica/skyberga/session-link.ts'
import { skybergaModules } from '../../src/mexerica/skyberga/wiring'

import type { FakeMac } from '../../../desktop/electron/main/mexerica/skyberga/fake-mac.ts'
import type { Hold } from '../../../desktop/electron/main/mexerica/skyberga/hold.ts'

type Step = Record<string, unknown>
type Answer = {
  work: string
  status: string
  steps: { index: number; status: string; reason?: string; saved?: true; sentItem?: true }[]
  left: Step[]
  screen: { title: string; controls: { role: string; label: string }[] } | null
}

const NUMBER = '482134967120'
const wire = (value: unknown) => JSON.parse(JSON.stringify(value ?? null)) as unknown
const until = async (ready: () => boolean) => {
  const end = performance.now() + 8000

  while (!ready()) {
    if (performance.now() > end) throw new Error('waited too long')
    await Bun.sleep(5)
  }
}

/** `lose`: the answer to starting the work never gets back, after the computer got it. */
async function rig(
  change: (mac: FakeMac) => void = () => {},
  { holdMs = 5, lose = false, bar = true } = {},
) {
  const mac = fakeMac()
  const site = mac.windows.Safari!
  const { press } = site.controls[2]!
  const notes = mac.windows.Notes!
  const chatWindow = mac.windows.Messenger!
  const deliver = chatWindow.controls[1]!.press!

  chatWindow.controls[1]!.press = (now) => {
    const message = chatWindow.controls[0]!.value

    deliver(now)
    chatWindow.controls.push({ role: 'AXStaticText', label: 'Sent: ' + message })
  }
  site.controls[2]!.press = (now) => {
    press!(now)
    site.controls.push({ role: 'AXStaticText', label: 'Protocol ' + NUMBER })
  }
  notes.file = 0
  notes.key = () => {
    notes.file!++
  }
  change(mac)
  const session = await fakeSession(mac, { holdMs, bar })
  const { owner, controller } = session
  const desktop = desktopRequest({
    runtime: { controller },
    binding: () => ({ ...owner, teamId: 'team' }),
    current: () => true,
    steps: session.steps,
    cloudConsent: () => true,
    browserAllowed: () => true,
  } as unknown as Parameters<typeof desktopRequest>[0])
  const module = await skybergaModules(
    () => true,
    async () => ({
      owner,
      request: async (op, fields) => {
        const answer = await desktop(
          wire({ ...fields, op, owner, teamId: 'team' }) as Record<string, unknown>,
        )

        if (lose && op === 'steps') {
          lose = false
          throw new Error('lost')
        }

        return wire(answer)
      },
    }),
    async () => {},
  )[0]!()
  const tool = module.handlers({
    userId: owner.userId,
    teamId: 'team',
    sessionId: owner.conversationId,
    turnKey: 'turn',
    turnOrigin: 'user',
    turnHuman: true,
    locale: 'en',
  }).skyberga_steps!
  const call = async (raw: Step) => {
    const reply = await tool(raw)

    return { error: reply.isError === true, answer: reply.structuredContent as unknown as Answer }
  }

  return { ...session, mac, call }
}

const type = (label: string, text: string) => ({ action: 'type', role: 'AXTextField', label, text })
const press = (label: string, extra: Step) => ({
  action: 'click',
  role: 'AXButton',
  label,
  ends: 'send',
  ...extra,
})
const form = [
  { action: 'open_url', url: 'https://lab.test/form' },
  type('Name', 'Ana'),
  type('Email', 'ana at lab'),
  press('Send form', { what: 'form' }),
]
const chat = (text: string, to = 'Bia') => [
  { action: 'open_app', app: 'Messenger' },
  type('Message', text),
  press('Deliver', { what: 'message', to }),
]
const note = (text: string) => [
  { action: 'open_app', app: 'Notes' },
  { action: 'type', role: 'AXTextArea', text },
  { action: 'keys', keys: 'cmd+s', what: 'note', to: 'Notes' },
]
/** The number as the page shows it to the Bot, never as the test knows it. */
const numberIn = ({ screen }: Answer) =>
  screen?.controls.map(({ label }) => /\d{12}/.exec(label)?.[0]).find(Boolean) ?? ''

test('the tool distinguishes a wrong field from a changed site so the Bot can correct its name', async () => {
  const { call, mac, hold } = await rig()
  const notices: Hold[] = []

  hold.subscribe((notice) => {
    if (notice) notices.push(notice)
  })

  expect((await call({ steps: [form[0]] })).answer.status).toBe('done')
  const first = (await call({ steps: [type('Nome completo', 'Ana'), ...form.slice(2)] })).answer

  expect(first.status).toBe('failed')
  expect(first.steps).toHaveLength(1)
  expect(first.steps[0]).toMatchObject({ status: 'failed', reason: 'not_found' })
  expect(mac.acted).toEqual(['open:com.apple.Safari'])
  const field = first.screen?.controls.find(
    (c) => c.role === 'AXTextField' && /^name$/i.test(c.label),
  )

  expect(field).toBeDefined()
  const retry = (await call({ steps: [{ ...first.left[0], ...field }, ...first.left.slice(1)] }))
    .answer

  expect(numberIn(retry)).toBe(NUMBER)
  expect(notices[0]).toMatchObject({ kind: 'send', what: 'form', to: 'lab.test' })
  expect(mac.sent).toEqual(['form:Ana:ana at lab'])
}, 30_000)

test('one request, with a pause and another window midway, does each thing once', async () => {
  // The site is slow to accept the first field, as in a browser just opened.
  const { call, mac, steps, work } = await rig((mac) => {
    mac.unready = 2
    mac.actMs = 10
  })
  const site = (await call({ steps: form })).answer

  expect(site.status).toBe('done')
  const found = numberIn(site)
  const going = call({ steps: [...chat('Your number is ' + found), ...note('Number ' + found)] })

  await until(() => (steps.current()?.steps.length ?? 0) === 2)
  work.pause()
  mac.front = 'Safari'
  const paused = (await going).answer

  expect(paused.status).toBe('paused')
  expect(mac.sent).toHaveLength(1)
  expect(await work.resume()).toBe(true)
  const cut = (await call({ work: paused.work })).answer

  expect(cut.status).toBe('failed')
  expect(cut.steps.at(-1)?.reason).toBe('target_changed')
  expect(cut.left[0]).toEqual({ action: 'switch_app', app: 'Messenger' })
  expect(cut.left.filter(({ action }) => action === 'type')).toHaveLength(1)
  const last = (await call({ steps: cut.left })).answer

  expect(last.status).toBe('done')
  expect(last.steps.filter(({ sentItem }) => sentItem)).toHaveLength(1)
  expect(last.steps.at(-1)).toMatchObject({ status: 'done', saved: true })
  expect(mac.sent).toEqual(['form:Ana:ana at lab', 'message:Your number is ' + NUMBER])
  expect(mac.windows.Notes!.controls[0]!.value).toBe('Number ' + NUMBER)
  expect(mac.windows.Notes!.file).toBe(1)
}, 30_000)

test('a lost answer is looked into by reading the window, and nothing goes twice', async () => {
  const { call, mac, steps } = await rig(undefined, { lose: true })

  expect((await call({ steps: form })).error).toBe(true)
  await until(() => steps.current()?.status === 'done')
  const seen = (await call({ steps: [] })).answer

  expect(numberIn(seen)).toBe(NUMBER)
  const replay = (await call({ steps: form })).answer

  expect(replay.steps.at(-1)?.reason).toBe('already_handled')
  expect(mac.sent).toEqual(['form:Ana:ana at lab'])
}, 30_000)

test('a lost start returns its id to wait on instead of starting or reading over live work', async () => {
  const { call, mac, hold } = await rig(undefined, { lose: true, bar: false })
  let released = false

  hold.subscribe((notice) => {
    if (released && notice) hold.shown(notice.id, notice.check)
  })
  const lost = await call({ steps: form })

  expect(lost.error).toBe(true)
  expect(lost.answer.status).toBe('unreachable')
  expect(lost.answer.work).toMatch(/^[\da-f-]{36}$/)
  await until(() => hold.current() !== null)
  const notice = hold.current()!

  expect(mac.sent).toEqual([])
  expect((await call({ steps: [] })).error).toBe(true)
  const waiting = call({ work: lost.answer.work })

  released = true
  hold.shown(notice.id, notice.check)
  const back = await waiting

  expect(back.error).toBe(false)
  expect(back.answer.status).toBe('done')
  expect(numberIn(back.answer)).toBe(NUMBER)
  expect(mac.sent).toEqual(['form:Ana:ana at lab'])
}, 30_000)

test('a send nobody could confirm is told as uncertain, and refused when asked again', async () => {
  const { call, mac } = await rig((mac) => {
    mac.windows.Messenger!.controls[1]!.press = (now) => {
      now.sent.push('message')
    }
  })
  const first = (await call({ steps: [...chat('Hi'), ...note('Sent')] })).answer

  expect(first.status).toBe('uncertain')
  expect(first.left).toEqual([])
  const again = (await call({ steps: [press('Deliver', { what: 'message', to: 'Bia' })] })).answer

  expect(again.status).toBe('uncertain')
  expect(again.steps[0]!.reason).toBe('already_handled')
  expect(mac.sent).toEqual(['message'])
}, 30_000)

test('nothing is written or sent to who the window does not name', async () => {
  for (const to of ['Caio', 'Messenger']) {
    const { call, mac } = await rig()
    const { status, steps } = (await call({ steps: chat('Hi', to) })).answer

    expect(status).toBe('failed')
    expect(steps.at(-1)?.reason).toBe('recipient_unknown')
    expect(mac.sent).toEqual([])
    expect(mac.windows.Messenger!.controls[0]!.value ?? '').toBe('')
  }
}, 30_000)

test('each send waits to be seen, says what and to whom, and can be cancelled', async () => {
  const { call, mac, hold } = await rig(undefined, { holdMs: 150, bar: false })
  const seen: Hold[] = []

  hold.subscribe((value) => {
    if (value) seen.push(value)
    if (value && seen.length > 1 && value.id === seen[0]?.id) hold.shown(value.id, value.check)
  })
  const first = call({ steps: form })

  await until(() => hold.current()?.what === 'form')
  await Bun.sleep(300)
  expect(mac.sent).toEqual([])
  hold.shown(hold.current()!.id, hold.current()!.check)
  expect((await first).answer.status).toBe('done')
  const going = call({ steps: [...chat('Hi'), ...note('Sent')] })

  await until(() => hold.current()?.what === 'message')
  expect(mac.sent).toHaveLength(1)
  expect(hold.current()).toMatchObject({ kind: 'send', count: 1, to: 'Bia' })
  hold.cancel(hold.current()!.id)
  const { status, left } = (await going).answer

  expect(status).toBe('cancelled')
  expect(left).toEqual([])
  expect(mac.sent).toEqual(['form:Ana:ana at lab'])
  expect(seen.length).toBeGreaterThanOrEqual(3)
}, 30_000)

test('a note the app shows no sign of saving is never told as saved', async () => {
  const { call } = await rig((mac) => {
    mac.windows.Notes!.key = () => {}
  })
  const { steps } = (await call({ steps: note('Hi') })).answer

  expect(steps.at(-1)).toMatchObject({ status: 'uncertain' })
  expect(steps.at(-1)?.saved).toBeUndefined()
}, 30_000)

test('a repeated message in a new call after a pause cannot send twice', async () => {
  const { call, work, mac } = await rig()
  const first = (await call({ steps: chat('Hi') })).answer

  expect(first.steps.at(-1)?.sentItem).toBe(true)
  work.pause()
  expect(await work.resume()).toBe(true)
  const again = (await call({ steps: chat('Hi') })).answer

  expect(again.steps.at(-1)?.reason).toBe('already_handled')
  expect(mac.sent).toEqual(['message:Hi'])
}, 30_000)

test('a message and its own delivery icon in a new row confirm one send without a text prefix', async () => {
  const { call, mac } = await rig((desktop) => {
    const { controls } = desktop.windows.Messenger!

    controls[1]!.press = () => {
      const body = controls[0]!.value!
      const inside = controls.length

      desktop.sent.push('message:' + body)
      controls[0]!.value = ''
      controls.push(
        { role: 'AXRow', frame: { x: 10, y: 70, width: 360, height: 40 } },
        {
          role: 'AXStaticText',
          label: body,
          inside,
          frame: { x: 18, y: 80, width: 285, height: 20 },
        },
        {
          role: 'AXImage',
          label: 'Delivered',
          inside,
          frame: { x: 330, y: 80, width: 20, height: 20 },
        },
      )
    }
  })
  const steps = chat('A number: 4821')
  const first = (await call({ steps })).answer

  expect(first.steps.at(-1)).toMatchObject({ status: 'done', sentItem: true })
  const again = (await call({ steps })).answer

  expect(again.steps.at(-1)?.reason).toBe('already_handled')
  expect(mac.sent).toEqual(['message:A number: 4821'])
}, 30_000)

test('an old sent item is not proof of a new one, even when the window changed', async () => {
  const { call } = await rig((mac) => {
    const conversation = mac.windows.Messenger!

    conversation.controls.push({ role: 'AXStaticText', label: 'Sent: Hi' })
    conversation.controls[1]!.press = () => {
      conversation.controls.push({ role: 'AXStaticText', label: 'Something changed' })
    }
  })
  const result = (await call({ steps: chat('Hi') })).answer

  expect(result.steps.at(-1)?.sentItem).toBeUndefined()
}, 30_000)

test('a missing bar never counts down invisibly', async () => {
  const { mac, call } = await rig(undefined, { bar: false })
  const result = (await call({ steps: chat('Hi') })).answer

  expect(result.status).toBe('cancelled')
  expect(result.steps.at(-1)?.reason).toBe('notice_unavailable')
  expect(mac.sent).toEqual([])
}, 30_000)
