// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isSavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import { jumpClock } from '../../../../../test-fixtures/clock/jump-clock.ts'
import {
  stepTemplates,
  stepWords,
  templateLocales,
} from '../../../../../shared/mexerica/skyberga-saved/step-words.ts'
import { fakeMac, fakeSession } from '../fake-mac.ts'
import { landsOn } from '../approve-step.ts'
import { readWorkSteps } from '../work-step.ts'

import { mayHelp } from './help.ts'
import { readStep } from './read-step.ts'
import { createSavedRecorder } from './recorder.ts'
import { createSavedRunner } from './runner.ts'
import { unsavable } from './savable.ts'
import { createYours } from './yours.ts'
import { yoursOnDesktop } from './yours-desktop.ts'

import type { SavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { WorkReport } from '../step-left.ts'

jumpClock()
const yours: SavedStep = { action: 'yours' }
const open: SavedStep = { action: 'open_app', app: 'Safari' }
const click = (label: string): SavedStep => ({ action: 'click', role: 'AXButton', label })
const TAB = '1/helper:1:1'
const SHEET = [open, yours, click('Entrar'), click('Registrar')]

/** A page with a password, and what comes after it. `right`: whether the password is accepted. */
async function rig(steps = SHEET, right = true, arrives: boolean | 'early' = false) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!
  const pressed: string[] = []
  const at = { secure: false, lets: true, behind: 0, back: 0, unseen: false }
  const button = (label: string, press = () => {}) => ({
    role: 'AXButton',
    label,
    press: () => {
      pressed.push(label)
      press()
    },
  })
  const inside = () => {
    safari.controls = [button('Registrar'), button('Aprovar (8)')]
  }
  const login = (label = 'Entrar') => {
    safari.controls = [
      { role: 'AXSecureTextField', label: 'Senha' },
      button(label, () => right && inside()),
    ]
  }

  safari.tab = TAB
  login()
  const session = await fakeSession(mac, {
    blockingReason: () => (at.secure ? 'secureInput' : null),
  })
  const where = async () => {
    const front = session.surface()

    return at.unseen || !front ? null : { window: { ...front, site: safari.site }, tab: safari.tab }
  }
  const locked = () => session.controller.snapshot(session.owner)?.state === 'paused_human'
  /** As the guard does when a password field gets the cursor. */
  const focus = () => {
    at.secure = true
    const { sessionId, generation } = session.controller.grant()!

    session.controller.handleGuardEvent({
      sessionId,
      generation,
      type: 'secureInput',
      source: 'secureInput',
      timestamp: Date.now(),
    })
  }
  const letGo = () => {
    at.secure = false
    session.controller.refreshResumeAvailability()
  }
  const passwords = createYours({
    look: async (signal) => {
      const grant = session.controller.grant()!
      const sight = at.secure ? null : await session.sees(grant, signal)

      return sight
    },
    where,
    secure: () => at.secure,
    locked,
    paused: session.work.paused,
    resume: session.work.resume,
    async behind() {
      at.behind++
      if (at.lets) letGo()

      return at.lets && session.work.resume()
    },
    async back() {
      at.back++
    },
  })
  const runner = createSavedRunner({
    steps: session.steps,
    grant: () => session.controller.grant(),
    checkpoint: session.work.checkpoint,
    volume: async () => true,
    changed: () => {},
    yours: passwords,
  })
  const request = { id: 'a', name: 'folha de ponto', steps }
  const until = async (ready: () => unknown) => {
    for (let n = 0; n < 2000 && !ready(); n++) await new Promise((done) => setTimeout(done, 20))
    assert.ok(ready())
  }

  if (arrives === 'early') {
    // The cursor was already in the field of an older page, and the lock comes after the first step.
    const off = session.steps.subscribe(({ steps: over }) => {
      if (over.length !== 1 || over[0]?.status !== 'done') return
      off()
      focus()
    })
  } else if (arrives) {
    // Steps asked for before it with no time of their own.
    session.steps.start(session.controller.grant()!, 'before', 'before', readWorkSteps([open])!)
    await session.steps.wait('before', 5000)
    let front: string | null = null

    // The lock is there as soon as the page is.
    Object.defineProperty(mac, 'front', {
      get: () => front,
      set(next: string | null) {
        front = next
        if (next === 'Safari' && runner.running() && !at.behind) focus()
      },
    })
  }

  const ended = runner.run(request)

  if (arrives !== 'early') await until(() => runner.progress()?.yours)
  // Long enough for the page to be looked at.
  await new Promise((done) => setTimeout(done, 2000))

  return {
    ...session,
    mac,
    safari,
    pressed,
    at,
    focus,
    letGo,
    login,
    inside,
    passwords,
    runner,
    ended,
    until,
  }
}

test('the person types the password, and Continue presses the button after it once', async () => {
  const { at, ended, passwords, pressed, runner } = await rig()

  assert.deepEqual([runner.progress()?.at, runner.progress()?.yours, pressed], [1, 'type', []])
  at.secure = true
  assert.equal(passwords.carryOn(), true)
  assert.deepEqual(await ended, { how: 'done' })
  assert.deepEqual([pressed, at.behind, at.back], [['Entrar', 'Registrar'], 1, 1])
  assert.equal(passwords.carryOn(), false)
})

test('a page that opens with the cursor in its password field is where the person goes on', async () => {
  const { at, ended, passwords, pressed, runner } = await rig(SHEET, true, true)

  assert.deepEqual([runner.progress()?.at, runner.progress()?.yours, pressed], [1, 'type', []])
  passwords.carryOn()
  assert.deepEqual(await ended, { how: 'done' })
  assert.deepEqual([pressed, at.behind], [['Entrar', 'Registrar'], 1])
})

test('a password field of the page before does not stand for the page still to open', async () => {
  const url: SavedStep = { action: 'open_url', url: 'https://ponto.test/' }
  const steps = [open, url, yours, click('Entrar'), click('Registrar')]
  const { at, ended, focus, letGo, mac, passwords, pressed, runner, safari, until, work } =
    await rig(steps, true, 'early')
  const opened = () => mac.acted.filter((what) => what === 'open:com.apple.Safari').length
  const before = opened()

  mac.opened = () => {
    Object.assign(safari, { title: 'Ponto', site: 'https://ponto.test' })
  }

  await new Promise((done) => setTimeout(done, 5000))
  assert.deepEqual([runner.progress()?.yours, passwords.carryOn(), pressed], [undefined, false, []])
  assert.equal(opened(), before)
  letGo()
  assert.equal(await work.resume(), true)
  await until(() => runner.progress()?.yours)
  assert.deepEqual([opened(), pressed], [before + 1, []])
  focus()
  await new Promise((done) => setTimeout(done, 2000))
  passwords.carryOn()
  assert.deepEqual(await ended, { how: 'done' })
  assert.deepEqual([pressed, at.behind], [['Entrar', 'Registrar'], 1])
})

test('a lock that stays on leaves everything to the person, and lets go at the next try', async () => {
  const { at, ended, passwords, pressed, runner, until } = await rig()

  Object.assign(at, { secure: true, lets: false })
  passwords.carryOn()
  await until(() => runner.progress()?.yours === 'leave')
  assert.deepEqual([pressed, at.back], [[], 1])
  at.secure = false
  passwords.carryOn()
  assert.equal((await ended).how, 'done')
  assert.deepEqual([pressed, at.behind], [['Entrar', 'Registrar'], 1])
})

test('what is no button waits for the cursor to leave the field', async () => {
  const { at, focus, passwords, pressed, runner, until } = await rig([
    open,
    yours,
    { ...click('Entrar'), role: 'AXLink' } as SavedStep,
  ])

  focus()
  passwords.carryOn()
  await until(() => runner.progress()?.yours === 'leave')
  assert.deepEqual([at.behind, pressed], [0, []])
  runner.cut()
})

test('another site or another window in its place gets no press', async () => {
  for (const secure of [true, false])
    for (const change of [{ site: 'https://other.test' }, { id: 999 }]) {
      const { at, ended, passwords, pressed, safari } = await rig()

      at.secure = secure
      Object.assign(safari, change)
      passwords.carryOn()
      assert.equal((await ended).how, 'stopped')
      assert.deepEqual(pressed, [])
    }
})

test('another tab of the same site gets no press, and another address of the same page does', async () => {
  for (const secure of [true, false])
    for (const [tab, how] of [
      ['1/helper:2:2', 'stopped'],
      ['1/helper:1:2', 'done'],
    ] as const) {
      const { at, ended, focus, passwords, pressed, safari } = await rig()

      focus()
      await new Promise((done) => setTimeout(done, 1000))
      if (!secure) at.secure = false
      safari.tab = tab
      passwords.carryOn()
      assert.equal((await ended).how, how)
      assert.equal(pressed.length, how === 'done' ? 2 : 0)
    }
})

test('a page seen first before it had its title is still the one to press in', async () => {
  for (const unseen of [true, false]) {
    const { at, ended, focus, passwords, pressed, safari } = await rig()

    focus()
    at.unseen = true
    safari.title = 'Ponto'
    await new Promise((done) => setTimeout(done, 1000))
    at.unseen = unseen
    passwords.carryOn()
    const { how } = await ended

    // With nobody to tell the title it has now, the one seen first stands.
    assert.equal(how, unseen ? 'stopped' : 'done')
    assert.deepEqual(pressed, unseen ? [] : ['Entrar', 'Registrar'])
  }
})

test('another tab of the same name after Continue gets no password button', async () => {
  for (const arrives of [false, true])
    for (const secure of [true, false])
      for (let looks = 0; looks < 14; looks++) {
        const { at, ended, letGo, passwords, runner, safari, until } = await rig(
          SHEET,
          true,
          arrives,
        )
        const enter = safari.controls[1]!
        const press = enter.press!
        let left = looks
        let tab = TAB
        let pressedIn: string | null = null
        let over = false

        // The person goes to another tab right before one of the times it is looked at.
        Object.defineProperty(safari, 'tab', {
          get() {
            if (left-- <= 0) tab = '1/helper:2:2'

            return tab
          },
        })
        enter.press = (...args) => {
          pressedIn = tab
          press(...args)
        }
        if (secure) at.secure = true
        else letGo()
        passwords.carryOn()
        void ended.then(() => {
          over = true
        })
        await until(() => over || runner.progress()?.yours === 'leave')
        runner.cut()
        assert.ok(
          pressedIn === null || pressedIn === TAB,
          JSON.stringify({ arrives, secure, looks }),
        )
      }
})

test('a window behind that does not tell its tab gets no press', async () => {
  for (const arrives of [false, true]) {
    const { at, ended, passwords, pressed, runner, safari, until } = await rig(SHEET, true, arrives)
    let over = false

    at.secure = true
    Object.defineProperty(safari, 'tab', { get: () => (at.behind ? undefined : TAB) })
    passwords.carryOn()
    void ended.then(() => {
      over = true
    })
    await until(() => over || runner.progress()?.yours === 'leave')
    runner.cut()
    assert.deepEqual([at.behind, pressed], [1, []])
  }
})

test('in a browser whose tabs have no number the person goes on, and an app has none to tell', async () => {
  for (const bundle of ['com.brave.Browser', 'org.mozilla.firefox', 'test.sheet'])
    for (const behind of [true, false]) {
      const { ended, focus, letGo, passwords, pressed, safari } = await rig()
      const app = bundle === 'test.sheet'

      Object.assign(safari, { bundle, tab: undefined })
      if (app) Object.assign(safari, { app: 'Sheet', site: undefined })
      focus()
      await new Promise((done) => setTimeout(done, 1000))
      if (!behind) letGo()
      passwords.carryOn()
      const { how } = await ended

      assert.deepEqual([how, pressed], app ? ['done', ['Entrar', 'Registrar']] : ['stopped', []])
      if (app) continue
      const own = await rig()

      Object.assign(own.safari, { bundle, tab: undefined })
      own.focus()
      await new Promise((done) => setTimeout(done, 1000))
      own.inside()
      own.letGo()
      own.passwords.carryOn()
      assert.equal((await own.ended).how, 'done')
      assert.deepEqual(own.pressed, ['Registrar'])
    }
})

test('the button after a password is only pressed in a tab known to be the same', () => {
  const window = { appPid: 1, windowId: 2, identity: '1:2:Ponto' }
  const lands = (tab?: string) => ({ appPid: 1, windowId: 2, at: { window, tab } })
  const on = (was?: string, now?: string) =>
    landsOn({ lands: lands(was) } as never, { window, tab: now } as never)

  assert.deepEqual([on(TAB, TAB), on(TAB, '1/helper:1:4'), on()], [true, true, true])
  for (const now of ['1/helper:2:2', '1/another:1:1', undefined]) assert.equal(on(TAB, now), false)
})

test('only the button after a password has its tab looked at once more, in front and behind', async () => {
  for (const behind of [true, false]) {
    const { controller, ended, focus, letGo, mac, passwords, steps } = await rig()

    focus()
    await new Promise((done) => setTimeout(done, 1000))
    if (!behind) letGo()
    passwords.carryOn()
    assert.equal((await ended).how, 'done')
    assert.deepEqual(mac.heldFor, ['Entrar'])
    // What is done by its place on the screen could not be done with the control in hand.
    const button = { role: 'AXButton', label: 'Registrar' }
    const others = [
      { action: 'double_click', ...button },
      { action: 'scroll', direction: 'down', ...button },
    ]

    steps.start(controller.grant()!, 'others', 'others', readWorkSteps(others)!)
    assert.ok((await steps.wait('others', 20_000))?.steps.length)
    assert.deepEqual(mac.heldFor, ['Entrar'])
  }
})

test('a wrong password is not tried again', async () => {
  for (const secure of [true, false]) {
    const { at, ended, passwords, pressed } = await rig(SHEET, false)

    at.secure = secure
    passwords.carryOn()
    assert.deepEqual(await ended, { how: 'stopped', at: 1, reason: 'yours' })
    assert.deepEqual(pressed, ['Entrar'])
  }
})

test('two buttons of that name, or another name, get no press', async () => {
  for (const labels of [['Entrar', 'Entrar'], ['Não entrar'], ['Entrar e excluir conta']]) {
    const { ended, focus, passwords, pressed, safari } = await rig()

    safari.controls = [
      safari.controls[0]!,
      ...labels.map((label) => ({ role: 'AXButton', label, press: () => pressed.push(label) })),
    ] as typeof safari.controls
    focus()
    passwords.carryOn()
    assert.equal((await ended).how, 'stopped')
    assert.deepEqual(pressed, [])
  }
})

test('the person who entered by themselves is not asked to enter again', async () => {
  const { ended, inside, passwords, pressed } = await rig()

  inside()
  passwords.carryOn()
  assert.equal((await ended).how, 'done')
  assert.deepEqual(pressed, ['Registrar'])
})

test('a button that approves keeps its question, and is never skipped', async () => {
  const steps = [open, yours, click('Aprovar (3)')]
  const { ended, focus, hold, login, passwords, pressed } = await rig(steps)
  const asked: unknown[] = []

  hold.subscribe((notice) => notice && asked.push(notice.to))
  login('Aprovar (8)')
  focus()
  passwords.carryOn()
  assert.equal((await ended).how, 'done')
  assert.deepEqual([asked, pressed], [['Aprovar (8)'], ['Aprovar (8)']])
})

test('cancel ends the wait', async () => {
  const { ended, passwords, pressed, runner } = await rig()

  runner.cut()
  assert.deepEqual(await ended, { how: 'cut' })
  assert.deepEqual([passwords.carryOn(), pressed], [false, []])
})

test('the keys go to a helper, one window is pressed behind it, and all is as it was after', async () => {
  const mac = fakeMac()
  const session = await fakeSession(mac)
  const did: string[] = []
  const lock = { on: true }
  const at = { front: true, tab: 'helper:1:1' }
  const { controller, work, sees } = session
  const mode = () => controller.grant()?.mode
  const hands = {
    sees,
    pin: (app: string) => did.push('pin ' + app),
    unpin: () => did.push('unpin'),
    open: async ({ bundleId }: { bundleId: string }) => did.push(`open ${bundleId} ${mode()!}`),
  }
  const core = {
    controller,
    work,
    root: '',
    runtime: { guard: { health: () => ({ secureInput: lock.on }) } },
    driver: {
      probe: async () => ({
        ...session.surface()!,
        pages: ['https://lab.test/login'],
        startTime: '1',
        stepTab: at.tab,
      }),
    },
    visible: <T>(seen: T) => seen,
  }
  const made = yoursOnDesktop(core as never, hands as never, () => {
    did.push('keys')
    if (at.front) lock.on = false

    return { front: () => at.front, stop: () => void did.push('keys back') }
  })

  mac.front = 'Safari'
  const window = { ...session.surface()!, bundleId: 'com.apple.Safari' }

  assert.equal((await made.where())?.window.site, 'https://lab.test')
  assert.equal(made.locked(), false)
  assert.equal(await made.behind(window, 'turn', '1/helper:1:1'), true)
  assert.equal(mode(), 'background')
  await made.back()
  const all = ['keys', 'pin com.apple.Safari', 'unpin', 'open com.apple.Safari act', 'keys back']

  assert.deepEqual([did, mode()], [all, 'act'])
  did.length = 0
  Object.assign(at, { front: false })
  lock.on = true
  assert.equal(await made.behind(window, 'turn'), false)
  await made.back()
  assert.deepEqual([did, mode()], [all.filter((what) => !what.startsWith('pin')), 'act'])
  // Another tab, a number from a helper that started again, and a number that is gone.
  for (const tab of ['helper:2:2', 'another:1:1', undefined]) {
    Object.assign(at, { front: true, tab })
    did.length = 0
    assert.equal(await made.behind(window, 'turn', '1/helper:1:1'), false)
    await made.back()
    assert.deepEqual([did, mode()], [all.filter((what) => !what.startsWith('pin')), 'act'])
  }
  // The person chose to only be shown, and Continue does not undo it.
  const grant = controller.grant()!
  const { sessionId, generation } = grant

  await controller.command(grant, { type: 'setMode', sessionId, generation, mode: 'show' })
  did.length = 0
  at.front = true
  assert.equal(await made.behind(window, 'turn'), false)
  await made.back()
  assert.deepEqual([did, mode()], [[], 'show'])
})

test('a stop is saved with nothing about the field, and no key right after it', () => {
  assert.ok(isSavedStep(yours))
  assert.ok(!isSavedStep({ ...yours, label: 'Senha' }))
  assert.equal(unsavable(SHEET), null)
  for (const keys of ['return', 'enter', 'space', 'tab'])
    assert.deepEqual(unsavable([open, yours, { action: 'keys', keys }]), { why: 'other', at: 2 })
  assert.equal(unsavable([open, yours, click('Entrar'), { action: 'keys', keys: 'cmd+n' }]), null)
  assert.ok(!mayHelp({ id: 'a', name: 'x', steps: SHEET }, 3))
  for (const locale of templateLocales) {
    assert.ok(stepTemplates(locale).yours, locale)
    assert.deepEqual(readStep(stepWords(yours, locale), locale), yours, locale)
  }
})

const report = (statuses: WorkReport['steps'][number]['status'][], reason?: 'locked') =>
  ({
    status: reason ? 'failed' : 'done',
    steps: statuses.map((status, index) => ({
      index,
      status,
      ...(status === 'failed' && { reason }),
    })),
  }) as WorkReport

test('a password in what was just done is kept as a stop', () => {
  const recorder = createSavedRecorder({
    account: () => 'ana',
    target: async () => null,
    changed: () => {},
  })
  const site = { action: 'open_url', url: 'https://ponto.test/' }
  const secret = { action: 'type', role: 'AXSecureTextField', text: 'girassol' }
  const named = { action: 'type', role: 'AXTextField', label: 'Senha', text: 'girassol' }
  const enter = { action: 'click', role: 'AXButton', label: 'Entrar' }
  const job = (steps: object[], ...told: Parameters<typeof report>) =>
    recorder.job(readWorkSteps(steps)!, report(...told))

  for (const field of [secret, named]) {
    recorder.clear()
    job([site, field], ['done', 'failed'], 'locked')
    assert.deepEqual(recorder.now(), { steps: [site] }, 'with nothing after it there is no stop')
    recorder.yours(null)
    job([enter], ['done'])
    assert.deepEqual(recorder.now(), { steps: [site, yours, enter] })
    assert.ok(!JSON.stringify(recorder.now()).includes('girassol'))
  }
  recorder.clear()
  recorder.yours(1)
  job([site, enter], ['done', 'done'])
  assert.deepEqual(recorder.now(), { steps: [site, yours, enter] })
  recorder.clear()
  recorder.yours(null)
  assert.deepEqual(recorder.now(), { why: 'nothing' })
  recorder.add([{ action: 'open_app', app: 'Mail' }])
  recorder.yours(null)
  recorder.add([{ action: 'open_app', app: 'Notes' }])
  assert.equal(JSON.stringify(recorder.now()).includes('yours'), false)
  recorder.dispose()
})
