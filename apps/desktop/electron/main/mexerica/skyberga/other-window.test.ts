// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// An app with more than one window open: the Agent is told of the others and goes to one by its title.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'
import { createLiveQuestion } from '../../skyberga/live/live-question.ts'
import { readCall } from '../../skyberga/live/live-tools-schema.ts'
import { refused, toolDone } from '../../skyberga/live/live-transport.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { liveOtherWindow } from './live-other-window.ts'
import { otherWindows, withWindows } from './other-windows.ts'
import { stepsLeft } from './step-left.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeMac } from './fake-mac.ts'

jumpClock()

const go = (window: string) => ({ action: 'switch_window', window })
const write = { action: 'type', role: 'AXTextArea', text: 'Paula' }

/** An editor with these windows open, the first one in front. */
function editor(titles: string[], app = { app: 'Editor', bundle: 'test.editor' }) {
  const mac = fakeMac()

  mac.windows = Object.fromEntries(
    titles.map((title, at) => [
      `w${String(at)}`,
      { ...app, pid: 70, id: 700 + at, title, controls: [{ role: 'AXTextArea' }] },
    ]),
  )
  mac.front = 'w0'

  return mac
}

async function run(mac: FakeMac, steps: object[]) {
  const { steps: work, controller } = await fakeSession(mac, { bar: false })
  const id = randomUUID()

  work.start(controller.grant()!, 'turn', id, readWorkSteps(steps)!)

  return (await work.wait(id, 60_000))!
}
const written = (mac: FakeMac) =>
  Object.values(mac.windows).map(({ controls }) => controls[0]?.value ?? '')

test('the screen names the other windows of the app', async () => {
  const three = await run(editor(['cardápio.txt', 'convidados.txt', 'Sem Título']), [])
  const one = await run(editor(['cardápio.txt']), [])

  assert.deepEqual(three.screen?.windows, ['convidados.txt', 'Sem Título'])
  assert.ok(one.screen && !('windows' in one.screen))
})

test('the window under a notice, which goes by the same title, is no other window', async () => {
  const { screen } = await run(editor(['cardápio.txt', 'Cardápio.txt', 'convidados.txt']), [])

  assert.deepEqual(screen?.windows, ['convidados.txt'])
})

test('a step goes to another window, and the next one writes there', async () => {
  const mac = editor(['cardápio.txt', 'convidados.txt'])
  const { status, screen } = await run(mac, [go('Convidados.txt'), write])

  assert.equal(status, 'done')
  assert.deepEqual(written(mac), ['', 'Paula'])
  assert.deepEqual([screen?.title, screen?.windows], ['convidados.txt', ['cardápio.txt']])
})

for (const [titles, reason] of [
  [['cardápio.txt', 'contas.txt'], 'not_found'],
  [['cardápio.txt', 'convidados.txt', 'convidados.txt'], 'target_changed'],
] as const)
  test(`with ${titles.slice(1).join(' and ')} open, nothing is written in any: ${reason}`, async () => {
    const mac = editor([...titles])
    const report = await run(mac, [go('convidados.txt'), write])

    assert.deepEqual([report.status, report.steps.at(-1)?.reason], ['failed', reason])
    assert.deepEqual([mac.front, written(mac).join('')], ['w0', ''])
    assert.deepEqual(report.screen?.windows, titles.slice(1))
  })

for (const title of ['Nubank', 'Chase', 'Internet Banking', 'Online banking', 'Bank statement.pdf'])
  test(`a window left to the person is not named, nor brought to the front: ${title}`, async () => {
    const mac = editor(['cardápio.txt', title])
    const { screen, steps } = await run(mac, [go(title)])

    assert.deepEqual([steps.at(-1)?.reason, mac.front], ['protected_app', 'w0'])
    assert.ok(screen && !('windows' in screen))
  })

const SAFARI = { app: 'Safari', bundle: 'com.apple.Safari' }

test('the other windows of a browser are told by their place, never by their titles', async () => {
  const mac = editor(['Loja', 'Exame de sangue', 'Nubank', 'Receitas'], SAFARI)
  const { screen, steps } = await run(mac, [go('Exame de sangue')])

  assert.deepEqual([steps.at(-1)?.reason, mac.front], ['not_found', 'w0'])
  assert.deepEqual(screen?.windows, ['window 2', 'window 3'])
  const nameOnly = {
    screen: { ...screen, app: 'Google Chrome', title: 'Loja' },
    window: { appPid: 70, windowId: 700 },
  } as Parameters<typeof withWindows>[0]
  const list = async (_: object, browser: boolean) =>
    browser ? [{ appPid: 70, windowId: 701, title: 'Exame de sangue' }] : []

  assert.deepEqual((await withWindows(nameOnly, list)).windows, ['window 2'])
})

test('a private window of a browser has no place, and the helper is asked to leave it out', async () => {
  const mac = editor(['Loja', 'Exame de sangue', 'Receitas'], SAFARI)

  mac.windows.w1!.private = true
  const { screen, steps } = await run(mac, [go('window 2')])

  assert.deepEqual([steps.at(-1)?.status, mac.front], ['done', 'w2'])
  assert.deepEqual(screen?.windows, ['window 2'])
  const folder = mkdtempSync(join(tmpdir(), 'windows-'))
  const helper = join(folder, 'helper')
  const row = '{"appPid":70,"windowId":701,"windowTitle":"\'"$*"\'"}'

  writeFileSync(helper, `#!/bin/sh\necho '[${row}]'\n`, { mode: 0o755 })
  const { list } = otherWindows(helper)
  const asked = async (browser: boolean) =>
    (await list({ appPid: 70, windowId: 700 }, browser)).map(({ title }) => title)

  assert.deepEqual(await asked(true), ['--browser-windows 70'])
  assert.deepEqual(await asked(false), ['--watch-windows'])
  rmSync(folder, { recursive: true })
})

test('nothing else is done in a list once a page that nobody has seen came to the front', async () => {
  const shuffled = (mac: FakeMac) => {
    const { w0, w1, w2 } = mac.windows

    mac.windows = { w0: w0!, w2: w2!, w1: w1! }
  }

  for (const change of [undefined, shuffled])
    for (const after of [
      [write],
      [{ action: 'keys', keys: 'cmd+s' }, write],
      [{ action: 'move_file', from: 'Desktop/a.txt', to: 'Desktop/b.txt' }, write],
      [{ action: 'switch_app', app: 'Safari' }, write],
    ]) {
      const mac = editor(['Loja', 'Exame de sangue', 'Receitas'], SAFARI)

      change?.(mac)
      mac.files = new Set(['Desktop/a.txt'])
      const report = await run(mac, [go('window 2'), ...after])
      const [came, next, ...rest] = report.steps

      assert.deepEqual([came?.status, next?.status, rest.length], ['done', 'failed', 0])
      assert.deepEqual([report.status, next?.reason, report.left], ['failed', 'target_changed', []])
      assert.deepEqual([...written(mac), ...mac.files], ['', '', '', 'Desktop/a.txt'])
      assert.equal(mac.front, change ? 'w2' : 'w1')
      assert.equal(report.screen?.title, mac.windows[mac.front!]!.title)
    }
})

test('a document that is called as a place is gone to by its title, and written in', async () => {
  const mac = editor(['cardápio.txt', 'convidados.txt', 'Window 2'])

  assert.equal((await run(mac, [go('window 2'), write])).status, 'done')
  assert.deepEqual(written(mac), ['', '', 'Paula'])
})

test('a browser window is gone to by its place, though its page changes its title', async () => {
  for (const [place, front] of [
    ['window 2', 'w1'],
    ['Window 3', 'w3'],
    ['window 4', 'w0'],
    ['window 1', 'w0'],
  ] as const) {
    const mac = editor(['Loja', 'Exame de sangue', 'Nubank', 'Receitas'], SAFARI)

    mac.raised = () => {
      mac.windows[mac.front!]!.title = '(1) Chegou'
    }
    const { steps } = await run(mac, [go(place)])

    assert.equal(mac.front, front, place)
    assert.equal(steps.at(-1)?.status, front === 'w0' ? 'failed' : 'done')
  }
  const mac = editor(['Loja', 'Receitas'], SAFARI)

  mac.guarded = true
  assert.equal((await run(mac, [go('window 2')])).steps.at(-1)?.reason, 'protected_app')
  assert.equal(mac.front, 'w0')
})

test('the window in front is the one asked for, unless another goes by its title', async () => {
  for (const [titles, status] of [
    [['cardápio.txt', 'convidados.txt'], 'done'],
    [['cardápio.txt', 'cardápio.txt'], 'failed'],
  ] as const) {
    const mac = editor([...titles])

    assert.equal((await run(mac, [go('cardápio.txt'), write])).status, status)
    assert.deepEqual(written(mac), [status === 'done' ? 'Paula' : '', ''])
  }
})

test('what is left begins with the way back to the window it was for', () => {
  const open = { action: 'open_app', app: 'Editor' }
  const back = { action: 'switch_app', app: 'Editor' }
  const left = (said: object[], done: number) =>
    stepsLeft(
      readWorkSteps(said)!,
      Array.from({ length: done }, (_, index) => ({ index, status: 'done', ms: 1 })),
      'stopped',
    )

  assert.deepEqual(left([open, go('a'), write], 2), [back, go('a'), write])
  assert.deepEqual(left([go('a'), write], 1), [go('a'), write])
  assert.deepEqual(left([open, go('a'), go('b')], 2), [back, go('b')])
  assert.deepEqual(left([go('a'), open, write], 2), [back, write])
})

test('in an app left to the person, no other window comes to the front', async () => {
  for (const title of ['Conversa da Bia', 'Conversa do Rui']) {
    const mac = editor(['Conversa da Ana', 'Conversa da Bia'])

    mac.guarded = true
    assert.equal((await run(mac, [go(title)])).steps.at(-1)?.reason, 'protected_app')
    assert.equal(mac.front, 'w0')
  }
  const raised: number[] = []
  const diary = { appPid: 70, windowTitle: 'Mine', bundleId: 'test.diary', appName: 'Diary' }
  const other = liveOtherWindow(
    {
      checkCapture: () => ({ kind: 'policy_denied', status: 403 }),
      surface: () => ({
        ...diary,
        identity: 'diary',
        category: 'ordinary',
        windowId: 700 + raised.length,
        focused: true,
      }),
      windows: {
        list: async () => [{ appPid: 70, windowId: 701, title: 'Mine' }],
        raise: async ({ windowId }) => !!raised.push(windowId),
      },
    },
    () => true,
    (kind) => (kind === 'policy_denied' ? 'protected_app' : 'failed'),
  )

  assert.equal(await other({} as never, 'Mine', new AbortController().signal), 'protected_app')
  assert.deepEqual(raised, [])
})

test('a place is for a list, that ends there: a step on its own goes to no page', async () => {
  const mac = editor(['Loja', 'Receitas'], SAFARI)
  const { direct, controller, hold, surface } = await fakeSession(mac, { bar: false })
  const live = createLiveQuestion(hold, surface as never, () => null, 10)
  const voice = live.guard(async (step, grant, signal, there) => {
    const result = await direct(step as never, grant, signal, there)

    return result === 'done' ? toolDone : refused(result)
  })
  const { signal } = new AbortController()
  const at = (window: string) => voice(go(window) as never, controller.grant()!, signal)

  assert.deepEqual([await at('window 2'), mac.front], [refused('not_found'), 'w0'])
  for (const one of Object.values(mac.windows)) Object.assign(one, { app: 'Editor', bundle: 'e' })
  assert.deepEqual([await at('Receitas'), mac.front], [toolDone, 'w1'])
  live.dispose()
})

test('a window that is another one by the time it comes is not the one asked for', async () => {
  const mac = editor(['cardápio.txt', 'convidados.txt'])

  mac.raised = () => {
    mac.windows.w1!.title = 'contas.txt'
  }
  const { status } = await run(mac, [go('convidados.txt'), write])

  assert.equal(status, 'failed')
  assert.deepEqual(written(mac), ['', ''])
})

test('a title that is not one is refused before anything runs', () => {
  for (const window of [undefined, '', 7, 'a'.repeat(161), 'a\nb'])
    assert.equal(readCall('act', { action: 'switch_window', window }), null)
  assert.equal(readCall('act', { ...go('a'), app: 'Notes' }), null)
  assert.deepEqual(readCall('act', go('a'))?.direct, go('a'))
})
