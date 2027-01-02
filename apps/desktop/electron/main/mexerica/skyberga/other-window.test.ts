// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// An app with more than one window open: the Agent is told of the others and goes to one by its title.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'
import { readCall } from '../../skyberga/live/live-tools-schema.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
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

test('a window left to the person is not named, nor brought to the front', async () => {
  const mac = editor(['cardápio.txt', 'Nubank'])
  const { screen, steps } = await run(mac, [go('Nubank')])

  assert.deepEqual([steps.at(-1)?.reason, mac.front], ['protected_app', 'w0'])
  assert.ok(screen && !('windows' in screen))
})

test('the other windows of a browser are not named', async () => {
  const mac = editor(['Loja', 'Exame de sangue'], { app: 'Safari', bundle: 'com.apple.Safari' })
  const { screen } = await run(mac, [])

  assert.ok(screen && !('windows' in screen))
})

test('a title that is not one is refused before anything runs', () => {
  for (const window of [undefined, '', 7, 'a'.repeat(161), 'a\nb'])
    assert.equal(readCall('act', { action: 'switch_window', window }), null)
  assert.equal(readCall('act', { ...go('a'), app: 'Notes' }), null)
  assert.deepEqual(readCall('act', go('a'))?.direct, go('a'))
})
