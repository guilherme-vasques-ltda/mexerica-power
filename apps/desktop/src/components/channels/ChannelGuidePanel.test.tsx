import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ChannelGuide, UpdateChannelGuide } from '../../api'

const dom = new Window()
const initial = {
  guide: 'Initial <script>literal</script>',
  guideRevision: 3,
  canEdit: true,
  maxLength: 4000,
}
let server: ChannelGuide = initial
let readError: Error | undefined
let write = async (input: UpdateChannelGuide) => {
  server = { ...server, guide: input.guide.trim(), guideRevision: input.guideRevision + 1 }

  return server
}
const calls: UpdateChannelGuide[] = []

Object.assign(dom, {
  api: {
    agentGetChannelGuide: async () => {
      if (readError) throw readError

      return server
    },
    agentUpdateChannelGuide: async (_channel: string, _team: string, input: UpdateChannelGuide) => {
      calls.push(input)

      return write(input)
    },
  },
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

const { ChannelGuidePanel } = await import('./ChannelGuidePanel')
const { UnsavedChangesGuard } = await import('../UnsavedChangesGuard')
const { unsavedChanges } = await import('../../lib/unsavedChanges')
const { createRoot } = await import('react-dom/client')

async function mount() {
  const container = dom.document.createElement('div')
  const client = new QueryClient()

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const flush = () =>
    act(async () => {
      await Bun.sleep(12)
    })

  await act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <UnsavedChangesGuard />
        <ChannelGuidePanel
          channelId="group"
          teamId="team"
          userId="owner"
          paneId="primary"
          visible
        />
      </QueryClientProvider>,
    ),
  )
  await flush()

  function button(text: string) {
    const found = [...dom.document.querySelectorAll('button')].find(
      (item) => item.textContent === text,
    )

    assert.ok(found, `button: ${text}`)

    return found
  }

  return {
    container,
    client,
    flush,
    button,
    click: (text: string) => act(() => button(text).click()),
    async type(text: string) {
      const area = container.querySelector('textarea')

      assert.ok(area)
      await act(() => {
        Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set?.call(
          area,
          text,
        )
        area.dispatchEvent(new dom.Event('input', { bubbles: true }))
      })
    },
    async unmount() {
      await act(() => root.unmount())
      client.clear()
      container.remove()
    },
  }
}

test('readers see literal text without edit controls', async () => {
  server = { ...initial, canEdit: false }
  const view = await mount()

  assert.match(view.container.textContent, /<script>literal<\/script>/)
  assert.equal(view.container.querySelector('script'), null)
  assert.equal(view.container.querySelector('button'), null)
  await view.unmount()
})

test('a failed keyboard save keeps the draft, a confirmed retry clears it with the original revision', async () => {
  server = initial
  calls.length = 0
  write = async () => {
    throw new Error('offline')
  }
  const view = await mount()

  await view.click('Edit guide')
  assert.equal(view.container.querySelector('textarea')?.maxLength, 4000)
  await view.type('  ')
  assert.match(view.container.textContent, /2 \/ 4000 characters/)
  await act(() => {
    view.container.querySelector('textarea')?.dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: 's',
        ctrlKey: true,
      }),
    )
  })
  await view.flush()
  assert.equal(view.container.querySelector('textarea')?.value, '  ')
  assert.match(view.container.textContent, /Could not save the channel guide/)
  const before = new dom.Event('beforeunload', { cancelable: true })

  assert.equal(dom.dispatchEvent(before), false)
  write = async (input) => {
    server = { ...server, guide: input.guide.trim(), guideRevision: 4 }

    return server
  }
  await view.click('Cancel')
  assert.match(dom.document.body.textContent, /Unsaved changes/)
  await view.click('Save and leave')
  await view.flush()
  assert.deepEqual(calls, [
    { guide: '  ', guideRevision: 3 },
    { guide: '  ', guideRevision: 3 },
  ])
  assert.match(view.container.textContent, /Add shared background/)
  assert.equal(unsavedChanges.hasChanges(), false)
  assert.equal(dom.dispatchEvent(new dom.Event('beforeunload', { cancelable: true })), true)
  await view.unmount()
})

test('background updates preserve the draft and require explicit discard before reload', async () => {
  server = initial
  const view = await mount()

  await view.click('Edit guide')
  await view.type('my pending notes')
  server = { ...initial, guide: 'Latest', guideRevision: 4 }
  await act(() => view.client.invalidateQueries())
  await view.flush()
  assert.equal(view.container.querySelector('textarea')?.value, 'my pending notes')
  assert.match(view.container.textContent, /The channel guide has changed/)
  assert.equal(view.button('Save guide').disabled, true)
  await view.click('Reload latest version')
  await view.click('Keep editing')
  assert.equal(view.container.querySelector('textarea')?.value, 'my pending notes')
  await view.click('Reload latest version')
  await view.click('Discard changes')
  await view.flush()
  assert.equal(view.container.querySelector('textarea'), null)
  assert.match(view.container.textContent, /Latest/)
  readError = new Error(
    '__ATLAS_API_ERROR__{"message":"Channel guide not found.","code":"not_found"}',
  )
  await act(() => view.client.invalidateQueries())
  await view.flush()
  assert.doesNotMatch(view.container.textContent, /Latest/)
  assert.match(view.container.textContent, /Could not load the channel guide/)
  readError = undefined
  await view.unmount()
})

test('a stale save keeps the draft in conflict, and revoked access removes it and the guard', async () => {
  server = initial
  calls.length = 0
  write = async () => {
    server = { ...initial, guide: 'Saved elsewhere', guideRevision: 4 }
    throw new Error(
      '__ATLAS_API_ERROR__{"message":"The channel guide changed.","code":"guide_conflict","status":409}',
    )
  }
  const view = await mount()

  await view.click('Edit guide')
  await view.type('my stale notes')
  await view.click('Save guide')
  await view.flush()
  assert.deepEqual(calls, [{ guide: 'my stale notes', guideRevision: 3 }])
  assert.equal(view.container.querySelector('textarea')?.value, 'my stale notes')
  assert.match(view.container.textContent, /The channel guide has changed/)
  assert.match(view.container.textContent, /Saved elsewhere/)
  assert.equal(view.button('Save guide').disabled, true)
  assert.equal(unsavedChanges.hasChanges(), true)
  readError = new Error(
    '__ATLAS_API_ERROR__{"message":"Channel guide not found.","code":"not_found"}',
  )
  await act(() => view.client.invalidateQueries())
  await view.flush()
  assert.equal(view.container.querySelector('textarea'), null)
  assert.doesNotMatch(view.container.textContent, /my stale notes|Saved elsewhere/)
  assert.equal(unsavedChanges.hasChanges(), false)
  assert.equal(calls.length, 1)
  readError = undefined
  await view.unmount()
})
