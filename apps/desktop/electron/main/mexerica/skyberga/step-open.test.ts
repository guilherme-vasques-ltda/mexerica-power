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

type Page = { tab?: string; address?: string }

/** Opens an address of a site whose page is in front, with something typed in it, and types there. */
async function opensOver(
  front: { tab?: string; page: string },
  asked: string,
  next?: Page & { after: number },
) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!
  const page = (value?: string) => [
    { role: 'AXWebArea', label: 'Order' },
    { role: 'AXTextField', label: 'Note', value },
  ]
  const old = page('a draft')
  const at = (path: string) => `https://lab.test${path}`

  mac.front = 'Safari'
  Object.assign(safari, { site: at(''), tab: front.tab, address: at(front.page), controls: old })
  mac.opened = () => {
    if (!next) return
    const { tab = front.tab, address = front.page, after } = next

    setTimeout(() => Object.assign(safari, { tab, address: at(address), controls: page() }), after)
  }
  const { controller, steps } = await fakeSession(mac)
  const began = performance.now()

  steps.start(
    controller.grant()!,
    'turn',
    'work',
    readWorkSteps([
      { action: 'open_url', url: at(asked) },
      { action: 'type', role: 'AXTextField', label: 'Note', text: 'paid' },
    ])!,
  )
  const report = await steps.wait('work', 30_000)

  return {
    report,
    took: performance.now() - began,
    note: () => safari.controls[1]!.value,
    old: () => old[1]!.value,
  }
}

for (const [name, tab, page] of [
  ['another one', '1/a:1:1', '/?order=1'],
  ['another one, with no number', undefined, '/?order=1'],
  ['the one asked for', '1/a:1:1', '/?order=2'],
  ['the one asked for, with no number', undefined, '/?order=2'],
] as const)
  test(`a page that stays in front is not told as just opened: ${name}`, async () => {
    const { report, took, note } = await opensOver({ tab, page }, '/?order=2')

    assert.equal(report?.status, 'uncertain')
    assert.equal(note(), 'a draft')
    assert.ok(took >= 10_000 && took < 11_500, String(took))
  })

for (const [name, tab, page, asked, next] of [
  ['another tab at the same address', '1/a:1:1', '/new', '/new', { tab: '1/a:2:2' }],
  ['the same page, loaded again', '1/a:1:1', '/new', '/new', { tab: '1/a:2:1' }],
  ['another page, with no number', undefined, '/new', '/?order=2', { address: '/?order=2' }],
  ['an address with no last slash', undefined, '/new', '', { address: '/' }],
] as const)
  test(`what was asked for is typed in the page that comes, never in the old one: ${name}`, async () => {
    for (const after of [50, 300, 800]) {
      const { report, took, note, old } = await opensOver({ tab, page }, asked, { ...next, after })

      assert.equal(report?.status, 'done')
      assert.deepEqual([old(), note()], ['a draft', 'paid'])
      assert.ok(took >= after && took < after + 1500, String(took))
    }
  })

for (const [name, title] of [
  ['with another title', 'Order 2'],
  ['with the same title', undefined],
] as const)
  test(`the page of a tab that had the address is left alone until it loads again: ${name}`, async () => {
    for (const reloads of [100, 700, 3000]) {
      const mac = fakeMac()
      const safari = mac.windows.Safari!
      const page = (value?: string) => [
        { role: 'AXWebArea', label: 'Order' },
        { role: 'AXTextField', label: 'Note', value },
      ]
      const [asked, old] = ['https://lab.test/?order=2', page('a draft')]

      mac.front = 'Safari'
      Object.assign(safari, {
        site: 'https://lab.test',
        address: 'https://lab.test/?order=1',
        tab: '1/a:1:1',
        controls: page(),
      })
      mac.opened = () => {
        setTimeout(() => {
          Object.assign(safari, { address: asked, tab: '1/a:2:2', controls: old, stale: true })
          if (title) safari.title = title
        }, 100)
        setTimeout(
          () => Object.assign(safari, { tab: '1/a:3:2', controls: page(), stale: false }),
          100 + reloads,
        )
      }
      const { controller, steps } = await fakeSession(mac)
      const began = performance.now()

      steps.start(
        controller.grant()!,
        'turn',
        'work',
        readWorkSteps([
          { action: 'open_url', url: asked },
          { action: 'type', role: 'AXTextField', label: 'Note', text: 'paid' },
        ])!,
      )
      const report = await steps.wait('work', 30_000)
      const took = performance.now() - began

      assert.equal(report?.status, 'done')
      assert.deepEqual([old[1]!.value, safari.controls[1]!.value], ['a draft', 'paid'])
      assert.ok(took >= reloads && took < reloads + 1500, String(took))
    }
  })

test('a page of the site that only changes its title is not the one just opened', async () => {
  const mac = fakeMac()
  const safari = mac.windows.Safari!

  mac.front = 'Safari'
  Object.assign(safari, { site: 'https://lab.test', address: 'https://lab.test/' })
  mac.opened = () => {
    safari.title = '(1) Lab'
  }
  const { controller, steps } = await fakeSession(mac)

  steps.start(
    controller.grant()!,
    'turn',
    'work',
    readWorkSteps([{ action: 'open_url', url: 'https://lab.test/?order=2' }])!,
  )

  assert.equal((await steps.wait('work', 30_000))?.status, 'uncertain')
})
