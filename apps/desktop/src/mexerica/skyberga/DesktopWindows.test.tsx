// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window({
  settings: { navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } },
})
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
const { LOCALES } = await import('../../i18n/languages.ts')
const { SKY_PT_BR, sky } = await import('./copy.ts')
const { createMemorySettingsBridge } = await import('./memory-settings.ts')
const { SkybergaSettings } = await import('./SkybergaSettings')
const { shortcutText, shortcutProblem } = await import('./shortcut-rules.ts')

test('Windows shows the keyboard labels and keeps system combinations out', () => {
  assert.equal(shortcutText('ctrl+shift+space', 'en'), 'Ctrl+Shift+Space')
  assert.equal(shortcutProblem('ctrl+shift+space'), null)
  for (const combo of ['ctrl+c', 'alt+tab', 'alt+f4', 'mod+e', 'ctrl+shift']) {
    assert.equal(shortcutProblem(combo)?.problem, 'reserved')
  }
})

test('on Windows no text calls the computer a Mac, in any language', () => {
  for (const { code } of LOCALES)
    for (const key of Object.keys(SKY_PT_BR) as (keyof typeof SKY_PT_BR)[])
      if (key.includes('Mac') && !key.includes('Windows'))
        assert.doesNotMatch(sky(key, undefined, code), /\bMac/)
  assert.equal(
    sky('Jev source: {source}, off. Only on this Mac.', { source: 'Mac' }, 'en'),
    'Jev source: Mac, off. Only on this PC.',
  )
  assert.equal(sky('Skyberga is off on this Mac.', undefined, 'pl').includes('PC'), true)
  assert.equal(
    sky('Nothing has left this Mac yet.', undefined, 'en'),
    'Nothing has left this PC yet.',
  )
})

test('on Windows Settings shows only what works there', async () => {
  const el = dom.document.createElement('div')
  const root = createRoot(el as unknown as HTMLElement)

  await act(async () =>
    root.render(createElement(SkybergaSettings, { bridge: createMemorySettingsBridge() })),
  )
  const text = el.textContent ?? ''

  assert.match(text, /Use Skyberga on this PC/)
  assert.match(text, /Bring focus to Skyberga/)
  assert.match(text, /Pause everything/)
  assert.match(text, /CtrlShiftSpace/)
  assert.doesNotMatch(text, /Point and Ask|VoiceOver|Protected apps|Jev|Live|Skyberga Quick|Mac/)
  await act(() => root.unmount())
})

test('the Windows Live preview offers the cloud choices without key or Voice setup', async () => {
  const el = dom.document.createElement('div')
  const root = createRoot(el as unknown as HTMLElement)
  const bridge = createMemorySettingsBridge({
    enabled: true,
    windowsLive: true,
    openaiLiveVoiceConnection: 'available',
  })

  await act(async () => root.render(createElement(SkybergaSettings, { bridge })))
  const text = el.textContent ?? ''

  assert.match(text, /Live mode/)
  assert.match(text, /Gemini Live/)
  assert.match(text, /OpenAI Realtime/)
  assert.match(text, /Cost cap per session/)
  assert.doesNotMatch(text, /Your own key|Gemini Duplex|OpenAI Live|Keychain|Mac/)
  assert.equal(bridge.current().liveConfig ?? null, null)
  await act(() => root.unmount())
})
