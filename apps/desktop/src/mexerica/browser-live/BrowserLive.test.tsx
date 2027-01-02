import assert from 'node:assert/strict'

import { jest, test } from 'bun:test'
import { act } from 'react'

import { renderUi } from '../project-workspaces/ui-test-fixtures.tsx'

import { BrowserLive, BrowserTabControls } from './BrowserLive.tsx'

import type {
  BrowserLiveRequest,
  BrowserLiveResult,
  BrowserLiveTab,
} from '../../../shared/mexerica/browser-profiles.ts'

const tab: BrowserLiveTab = {
  id: 41,
  dockTab: 'page',
  origin: 'https://shop.example',
  profile: 'North',
  paused: false,
  step: 'look',
}
const scope = { team: 'team', session: 'chat' }
const image = 'data:image/jpeg;base64,YWJj'

function surface() {
  const calls: BrowserLiveRequest[] = []
  let tabs = [tab]
  const changes = new Set<() => void>()
  let intersect: ((value: boolean) => void) | undefined
  let wait: Promise<BrowserLiveResult> | undefined

  const install = async (legacyOnly?: true) => {
    Object.assign(window.api, {
      onBrowserLiveChanged(listener: () => void) {
        changes.add(listener)

        return () => {
          changes.delete(listener)
        }
      },
      async browserLive(request: BrowserLiveRequest) {
        calls.push(request)
        if (request.session !== scope.session || request.team !== scope.team) return { tabs: [] }
        if (request.action === 'pause') tabs = [{ ...tab, paused: true }]
        if (request.action === 'resume') tabs = [tab]
        if (request.action === 'stop') tabs = []
        if (request.action === 'frame') return wait ?? { tabs, frame: image }

        return { tabs }
      },
    })
    Object.defineProperty(window, 'IntersectionObserver', {
      value: class {
        constructor(cb: (rows: { isIntersecting: boolean }[]) => void) {
          intersect = (value) => cb([{ isIntersecting: value }])
        }
        observe() {}
        disconnect() {
          intersect = undefined
        }
      },
    })

    return <BrowserLive {...scope} legacyOnly={legacyOnly} />
  }

  return {
    install,
    calls,
    frames: () => calls.filter(({ action }) => action === 'frame').length,
    visible: (value: boolean) =>
      act(async () => {
        intersect?.(value)
      }),
    update: (next: BrowserLiveTab[]) =>
      act(async () => {
        tabs = next
        for (const change of changes) change()
      }),
    defer: (reply: Promise<BrowserLiveResult>) => {
      wait = reply
    },
    subscribed: () => changes.size > 0,
  }
}

test('only the visible tab requests a local picture and turning the preview off removes it', async () => {
  const ui = surface()

  await renderUi(ui.install, async ({ body, click }) => {
    assert.ok(body.textContent.includes('North'))
    assert.ok(body.textContent.includes('https://shop.example'))
    assert.ok(body.textContent.includes('Read a web page'))
    assert.equal(ui.frames(), 0)
    await ui.visible(true)
    assert.deepEqual(ui.calls.at(-1), { ...scope, id: 41, action: 'frame' })
    assert.equal(body.querySelector('img')?.src, image)
    await ui.visible(false)
    assert.equal(body.querySelector('img'), null)
    await ui.visible(true)
    await click('Live preview')
    assert.equal(body.querySelector('img'), null)
    assert.equal(localStorage.getItem('mexerica.browserLive.preview'), 'off')
    assert.equal(localStorage.length, 1)
    await ui.visible(true)
    assert.equal(ui.frames(), 2)
  })
  assert.equal(ui.subscribed(), false)
})

test('opening and taking over are separate, hand-back is explicit and closing the last tab drops the card', async () => {
  const ui = surface()

  await renderUi(ui.install, async ({ body, click }) => {
    await ui.visible(true)
    await click('Open tab')
    assert.deepEqual(ui.calls.at(-1), { ...scope, id: 41, action: 'open' })
    await click('Take over')
    assert.deepEqual(ui.calls.at(-1), { ...scope, id: 41, action: 'pause' })
    assert.equal(body.querySelector('img'), null)
    assert.ok(body.textContent.includes('can’t see or use'))
    await ui.visible(true)
    assert.equal(ui.frames(), 1)
    await click('Hand back to the Agent')
    assert.deepEqual(ui.calls.at(-1), { ...scope, id: 41, action: 'resume' })
    await ui.visible(true)
    assert.equal(body.querySelector('img')?.src, image)
    await click('Close tab')
    assert.deepEqual(ui.calls.at(-1), { ...scope, id: 41, action: 'stop' })
    assert.equal(body.querySelector('section'), null)
  })
})

test('a late picture is ignored after pause or a change of chat', async () => {
  const ui = surface()
  const frame = Promise.withResolvers<BrowserLiveResult>()

  ui.defer(frame.promise)
  await renderUi(ui.install, async ({ body, render }) => {
    await ui.visible(true)
    await ui.update([{ ...tab, paused: true }])
    await act(async () => frame.resolve({ tabs: [tab], frame: image }))
    assert.equal(body.querySelector('img'), null)
    assert.ok(body.textContent.includes('Hand back'))
    await ui.update([tab])
    await ui.visible(true)
    assert.equal(body.querySelector('img')?.src, image)
    await render(<BrowserLive team={scope.team} session="another" />)
    assert.equal(body.querySelector('section'), null)
    assert.equal(body.querySelector('img'), null)
  })
})

test('a browser pane can only hand back its own tab and never captures frames', async () => {
  const ui = surface()

  await renderUi(ui.install, async ({ body, render, click }) => {
    await ui.update([{ ...tab, paused: true }])
    await render(<BrowserTabControls {...scope} dockTab="another" />)
    assert.equal(body.querySelector('button'), null)
    const control: boolean[] = []

    await render(
      <BrowserTabControls
        {...scope}
        dockTab={tab.dockTab}
        onControl={(value) => {
          control.push(value)
        }}
      />,
    )
    assert.equal(control.at(-1), true)
    assert.ok(body.textContent.includes('You’re in control'))
    await click('Hand back to the Agent')
    assert.deepEqual(ui.calls.at(-1), { ...scope, id: 41, action: 'resume' })
    assert.equal(control.at(-1), false)
    assert.equal(ui.frames(), 0)
  })
})

test('a pending or refused action preserves a known handback without looking up the tab', async () => {
  const ui = surface()

  await renderUi(
    () => ui.install(true),
    async ({ body, render, click }) => {
      await ui.visible(true)
      assert.equal(body.querySelector('img')?.src, image)
      await click('Take over')
      const count = ui.calls.length

      await render(<BrowserLive {...scope} legacyOnly pausedOnly />)
      assert.equal(ui.subscribed(), false)
      assert.ok(body.textContent.includes('Hand back to the Agent'))
      assert.ok(!body.textContent.includes('shop.example'))
      assert.equal(body.querySelector('img'), null)
      await ui.update([tab])
      await ui.visible(true)
      assert.equal(ui.calls.length, count)
      await click('Hand back to the Agent')
      assert.deepEqual(ui.calls.slice(count), [
        { ...scope, legacyOnly: true, id: tab.id, action: 'resume' },
      ])
      assert.equal(body.querySelector('button'), null)
    },
  )
})

test('an older Desktop without the live preview bridge adds nothing to chat', async () => {
  await renderUi(<BrowserLive {...scope} />, async ({ body }) => {
    assert.equal(body.querySelector('section'), null)
    assert.equal(body.textContent, '')
  })
})

test('a temporary hold clears the last picture and automatically resumes after the hold ends', async () => {
  const ui = surface()
  const advance = () =>
    act(async () => {
      jest.advanceTimersByTime(500)
    })

  await renderUi(ui.install, async ({ body }) => {
    jest.useFakeTimers()
    try {
      await ui.visible(true)
      assert.equal(body.querySelector('img')?.src, image)
      ui.defer(Promise.resolve({ tabs: [tab] }))
      for (let i = 0; i < 4; i++) await advance()
      assert.equal(body.querySelector('img'), null)
      assert.ok(body.textContent.includes('Image preview unavailable'))
      ui.defer(Promise.resolve({ tabs: [tab], frame: image }))
      await advance()
      assert.equal(body.querySelector('img')?.src, image)
    } finally {
      jest.useRealTimers()
    }
  })
})
