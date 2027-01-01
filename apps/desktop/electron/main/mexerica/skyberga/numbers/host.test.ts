// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { DEFAULT_QUICK_SETTINGS } from '../../../../../src/mexerica/skyberga/quick-preferences.ts'
import { fakeMac, fakeSession } from '../fake-mac.ts'
import { display } from '../fake-reading.ts'
import { createNumbersHost } from './host.ts'

type Control = { role: string; label: string; frame: ReturnType<typeof at>; sends?: string }

const at = (x: number, y: number, width = 60, height = 20) => ({ x, y, width, height })

/** What the person is asked and what is pressed after "show numbers" and then `said`. */
async function choose(
  controls: Control[],
  said: string,
  {
    yes = true,
    before,
    meanwhile,
  }: { yes?: boolean; before?: Control[]; meanwhile?: Control[] } = {},
) {
  const mac = fakeMac()
  const put = (list: Control[]) => {
    mac.windows.Safari!.controls = list.map(({ sends, ...control }) => ({
      ...control,
      press: () => void mac.sent.push(sends ?? control.label),
    }))
  }

  put(controls)
  mac.front = 'Safari'
  const session = await fakeSession(mac, { bar: false })
  const asked: [string, string | null][] = []

  session.hold.subscribe((now) => {
    if (!now) return
    asked.push([now.kind, now.to])
    if (meanwhile) put(meanwhile)
    session.hold.shown(now.id, now.check)
    setTimeout(() => (yes ? session.hold.accept(now.id) : session.hold.cancel(now.id)), 5)
  })
  const seenAs = (seen = session.surface()) =>
    seen && { ...seen, ...display, surfaceIdentity: seen.identity }
  const numbers = createNumbersHost(
    {
      ...session,
      values: () => ({ enabled: true, quick: DEFAULT_QUICK_SETTINGS, userApps: [] }),
      current: () => true,
      lookInFront: async () => session.surface(),
      runtime: {
        checkCapture: () => session.checkCapture(),
        submit: (intent: Parameters<typeof session.controller.run>[0]) =>
          session.controller.run(intent),
        finishTurn() {},
      },
      driver: {
        metadata: (_: unknown, seen?: ReturnType<typeof session.surface>) => seenAs(seen),
        snapshot: session.snapshot,
      },
      overlay: { numbers() {} },
    } as unknown as Parameters<typeof createNumbersHost>[0],
    { register: () => true, unregister() {} },
    () => {},
  )

  await numbers.hears('mostre os números', () => {})
  if (before) put(before)
  const result = await numbers.hears(said, () => {})

  numbers.ask('hide')

  return { asked, pressed: mac.sent, error: result?.handled && !result.ok ? result.error : null }
}

const rows = (names: string[], button = 'Apagar', role = 'AXStaticText') =>
  names.flatMap((name, i) => [
    { role, label: name, frame: at(20, 40 + i * 60, 100) },
    { role: 'AXButton', label: button, frame: at(300, 40 + i * 60), sends: `${button} ${name}` },
  ])
const cards = (names: string[], button = 'Apagar') =>
  names.flatMap((name, i) => [
    { role: 'AXStaticText', label: name, frame: at(20, 40 + i * 120, 100) },
    { role: 'AXButton', label: button, frame: at(20, 80 + i * 120), sends: `${button} ${name}` },
  ])
const headed = (names: string[], button = 'Apagar') => rows(names, button, 'AXHeading')
const names = ['Ana', 'Bruno']

for (const [where, items] of [
  ['on the line', rows],
  ['in a heading on the line', headed],
  ['above', cards],
] as const)
  for (const number of [1, 2]) {
    test(`another item in the place of ${String(number)}, named ${where}: no press`, async () => {
      const { asked, pressed } = await choose(items(names, 'Abrir'), String(number), {
        before: items(names.toReversed(), 'Abrir'),
      })

      assert.deepEqual(asked, [])
      assert.deepEqual(pressed, [])
    })
    test(`the same during the question about ${String(number)}, named ${where}`, async () => {
      const { asked, pressed } = await choose(items(names), String(number), {
        meanwhile: items(names.toReversed()),
      })

      assert.equal(asked.length, 1)
      assert.deepEqual(pressed, [])
    })
  }

test('the same window after a yes is pressed once, and after a no never', async () => {
  const yes = await choose(rows(['Ana', 'Bruno']), 'clique no 2')

  assert.deepEqual(yes.asked, [['delete', 'Bruno']])
  assert.deepEqual(yes.pressed, ['Apagar Bruno'])
  const no = await choose(rows(['Ana', 'Bruno']), 'clique no 2', { yes: false })

  assert.deepEqual(no.pressed, [])
  assert.equal(no.error, 'quick_review_cancelled')
})

for (const said of ['clique no 1', '1', 'um', 'click 1'])
  test(`a button that pays, chosen with "${said}", asks with the amount first`, async () => {
    const pay = [{ role: 'AXButton', label: 'Pagar R$ 50', frame: at(20, 40, 90) }]
    const yes = await choose(pay, said)

    assert.deepEqual(yes.asked, [['pay', 'R$ 50']])
    assert.deepEqual(yes.pressed, ['Pagar R$ 50'])
    assert.deepEqual((await choose(pay, said, { yes: false })).pressed, [])
  })
