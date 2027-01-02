// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'

jumpClock()

const item = { role: 'AXMenuItem', label: 'Desktop' }
const pick = [{ action: 'click', ...item }]

for (const [name, leavesMs, items] of [
  ['a menu that leaves late is not in the screen given back', 600, 0],
  ['a menu that stays is told as it is', Infinity, 1],
] as const)
  test(name, async () => {
    const mac = fakeMac()
    let gone = Infinity

    mac.front = 'Notes'
    mac.windows.Notes!.controls = [
      { role: 'AXButton', label: 'Save' },
      {
        ...item,
        press: () => {
          mac.windows.Notes!.controls.push({ role: 'AXStaticText', label: 'Desktop chosen' })
          gone = performance.now() + leavesMs
        },
      },
    ]
    mac.reading = () => {
      if (performance.now() < gone) return
      const notes = mac.windows.Notes!

      notes.controls = notes.controls.filter(({ role }) => role !== 'AXMenuItem')
    }
    const { controller, steps } = await fakeSession(mac)

    steps.start(controller.grant()!, 'turn', 'work', readWorkSteps(pick)!)
    const report = await steps.wait('work', 30_000)

    assert.equal(report?.status, 'done')
    assert.equal(report.screen?.controls.filter(({ role }) => role === 'AXMenuItem').length, items)
  })

for (const [name, loadsMs, shows] of [
  ['the screen after a link is the one of the page it opened', 2500, 'Write to Caio'],
  ['a link that changes nothing is told as it is', Infinity, 'Pick a conversation'],
] as const)
  test(name, async () => {
    const mac = fakeMac()
    const safari = mac.windows.Safari!
    const bar = { role: 'AXButton', label: 'Reload' }
    const page = { role: 'AXWebArea', label: 'Chats' }
    let loaded = Infinity

    mac.front = 'Safari'
    safari.site = 'https://lab.test'
    safari.controls = [
      page,
      {
        role: 'AXLink',
        label: 'Caio',
        inside: 0,
        press: () => {
          bar.label = 'Stop'
          loaded = performance.now() + loadsMs
        },
      },
      { role: 'AXStaticText', label: 'Pick a conversation', inside: 0 },
      bar,
    ]
    mac.reading = () => {
      if (performance.now() < loaded) return
      bar.label = 'Reload'
      safari.controls[2]!.label = 'Write to Caio'
    }
    const { controller, steps } = await fakeSession(mac)
    const run = (id: string, asked: object[]) => {
      steps.start(controller.grant()!, 'turn', id, readWorkSteps(asked)!)

      return steps.wait(id, 30_000)
    }

    await run('look', [])
    const report = await run('open', [{ action: 'click', role: 'AXLink', label: 'Caio' }])

    assert.equal(report?.status, 'done')
    assert.ok(report.screen?.controls.some(({ label }) => label === shows))
  })

for (const [name, tab, takes] of [
  ['an address already open in another tab of the same title', '1/a:2:2', 0],
  ['the address of the page in front, loaded again', '1/a:2:1', 0],
  ['a tab that takes its time to come', '1/a:2:2', 3000],
] as const)
  test(`${name} is told as open when it comes`, async () => {
    const mac = fakeMac()
    const safari = mac.windows.Safari!

    mac.front = 'Safari'
    safari.site = 'https://lab.test'
    safari.tab = '1/a:1:1'
    safari.controls = [{ role: 'AXWebArea', label: 'Orders' }]
    mac.opened = () => {
      setTimeout(() => {
        safari.tab = tab
      }, takes)
    }
    const { controller, steps } = await fakeSession(mac)
    const began = performance.now()

    steps.start(
      controller.grant()!,
      'turn',
      'work',
      readWorkSteps([{ action: 'open_url', url: 'https://lab.test/?order=2' }])!,
    )
    const report = await steps.wait('work', 30_000)
    const took = performance.now() - began

    assert.equal(report?.status, 'done')
    assert.ok(took >= takes && took < takes + 1500, String(took))
  })

for (const [name, tab, page, asked, status, takes] of [
  [
    'stays is not told as the one just opened',
    '1/a:1:1',
    '/?order=1',
    '/?order=2',
    'uncertain',
    10_000,
  ],
  [
    'stays, with no number, is not told either',
    undefined,
    '/?order=1',
    '/?order=2',
    'uncertain',
    10_000,
  ],
  ['was the one asked for is told at once', '1/a:1:1', '/?order=2', '/?order=2', 'done', 0],
  [
    'was the one asked for is told with no number too',
    undefined,
    '/?order=2',
    '/?order=2',
    'done',
    0,
  ],
  ['was asked for without the last slash is told too', undefined, '/', '', 'done', 0],
] as const)
  test(`a page of the site that ${name}`, async () => {
    const mac = fakeMac()
    const safari = mac.windows.Safari!

    mac.front = 'Safari'
    mac.opened = () => {}
    Object.assign(safari, {
      site: 'https://lab.test',
      tab,
      address: `https://lab.test${page}`,
    })
    safari.controls = [
      { role: 'AXWebArea', label: 'Order' },
      { role: 'AXTextField', label: 'Note' },
    ]
    const { controller, steps } = await fakeSession(mac)
    const began = performance.now()

    steps.start(
      controller.grant()!,
      'turn',
      'work',
      readWorkSteps([
        { action: 'open_url', url: `https://lab.test${asked}` },
        { action: 'type', role: 'AXTextField', label: 'Note', text: 'paid' },
      ])!,
    )
    const report = await steps.wait('work', 30_000)
    const took = performance.now() - began

    assert.equal(report?.status, status)
    assert.equal(safari.controls[1]!.value, status === 'done' ? 'paid' : undefined)
    assert.ok(took >= takes && took < takes + 1500, String(took))
  })
