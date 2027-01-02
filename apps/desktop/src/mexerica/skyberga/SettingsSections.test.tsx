import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { settingsDestination } = await import('./desktop-bridge.ts')
const { createMemorySettingsBridge } = await import('./memory-settings.ts')
const { SkybergaSettings } = await import('./SkybergaSettings')

const mounted: { unmount: () => void }[] = []
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(async () => {
  await act(() => mounted.splice(0).forEach((root) => root.unmount()))
  dom.document.body.innerHTML = ''
})

async function mount(initial: Parameters<typeof createMemorySettingsBridge>[0] = {}) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  mounted.push(root)
  await act(async () => {
    root.render(createElement(SkybergaSettings, { bridge: createMemorySettingsBridge(initial) }))
    await settle()
  })
  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const open = () =>
    all('[data-section]')
      .filter((one) => !one.hasAttribute('hidden'))
      .map((one) => one.getAttribute('data-section'))
  const pick = (name: string) =>
    act(async () => {
      const button = all('nav button').find((one) => one.textContent === name)

      assert.ok(button, name)
      ;(button as unknown as HTMLElement).click()
      await settle()
    })
  const look = (text: string) =>
    act(async () => {
      const field = container.querySelector('[role="searchbox"]') as unknown as HTMLInputElement

      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
        field,
        text,
      )
      field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
      await settle()
    })
  /** What a search leaves on the page, by the name of each setting. */
  const found = () => all('[data-found]').map((one) => one.textContent)

  return { container, all, open, pick, look, found }
}

test('one section at a time, and the list says which', async () => {
  const { all, open, pick } = await mount({ enabled: true })

  assert.deepEqual(
    all('nav li').map((one) => one.textContent),
    ['AI', 'Voice', 'General', 'Skills', 'Privacy and safety'],
    'without an engine to ask about there is no About',
  )
  assert.deepEqual(open(), ['ai'])
  await pick('Privacy and safety')
  assert.deepEqual(open(), ['privacy'])
  assert.equal(all('nav [aria-current="page"]')[0]?.textContent, 'Privacy and safety')
})

test('with Skyberga off the page opens where it is turned on', async () => {
  const { open } = await mount({ enabled: false })

  assert.deepEqual(open(), ['general'])
})

test('a button of the pill opens the section of what it is about', async () => {
  for (const [part, section] of [
    ['live', 'voice'],
    ['protectedApps', 'privacy'],
    ['saved', 'skills'],
    ['quick', 'general'],
    ['jev', 'ai'],
  ] as const) {
    settingsDestination(part)
    const { open } = await mount({ enabled: false })

    assert.deepEqual(open(), [section], part)
  }
})

test('every setting is found by its own name, in whatever section it is', async () => {
  const { all, found, look } = await mount({
    enabled: true,
    menuBar: true,
    cornerBrowser: true,
    seesWindow: true,
  })
  const names = all('[role="switch"]').map((one) => one.getAttribute('aria-label') ?? '')

  assert.ok(names.length > 10)
  for (const name of names) {
    await look(name)
    assert.ok(
      found().some((text) => text.includes(name)),
      name,
    )
  }
})

test('the search ignores accents and capitals, and leaves only what has the words', async () => {
  const { all, found, look, open } = await mount({ enabled: true })

  await look('  NÚMBERS to choose ')
  assert.equal(found().length, 1)
  assert.match(found()[0] ?? '', /^Numbers to choose by/)
  assert.equal(all('nav [aria-current]').length, 0)
  await look('zzz')
  assert.deepEqual(found(), [])
  assert.match(all('[role="status"]').at(-1)?.textContent ?? '', /No setting matches “zzz”\./)
  await look('')
  assert.deepEqual(open(), ['ai'])
})

test('a protected app and a provider lead to the card that has them', async () => {
  const { found, look } = await mount({ enabled: true })

  await look('bitwarden')
  assert.match(found()[0] ?? '', /^Protected apps/)
  await look('openrouter')
  assert.match(found()[0] ?? '', /^Quick decisions/)
  await look('GPT-Live')
  assert.match(found()[0] ?? '', /^Live mode/)
})

test('what always asks has no switch, and says where it may miss a payment', async () => {
  const { all } = await mount({ enabled: true })
  const row = all('[data-section="privacy"] .px-4').find((one) =>
    one.textContent.startsWith('Ask before sending'),
  )

  assert.match(row?.textContent ?? '', /may not recognize every button that pays/)
  assert.match(row?.textContent ?? '', /Always on/)
  assert.equal(row?.querySelectorAll('button').length, 0)
})
