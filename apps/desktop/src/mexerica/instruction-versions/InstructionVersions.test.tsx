import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: { getItem: () => 'en', setItem: () => {} },
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const texts = ['', 'Be kind.', 'Be kind.\nAsk the deadline.', 'Be quick.']
let offered = true
let count = 3
let restored: unknown[] = []
let refusal: Error | null = null
let unread: number | null = null

Object.assign(dom, {
  api: {
    mexericaInstructionVersionsOffered: async () => offered,
    mexericaInstructionVersions: async () =>
      Array.from({ length: count }, (_, i) => ({ revision: count - i, source: 'person' })),
    mexericaInstructionVersion: async ({ revision }: { revision: number }) => {
      if (revision === unread) throw new Error('offline')

      return { revision, instructions: texts[revision] }
    },
    mexericaRestoreInstructions: async (request: { revision: number }) => {
      restored.push(request)
      if (refusal) throw refusal

      return { instructions: texts[request.revision], revision: count + 1 }
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { InstructionVersions } = await import('./InstructionVersions')

const wait = (ms = 40) => act(() => Bun.sleep(ms))
const body = () => dom.document.body as unknown as HTMLElement
const button = (label: string) =>
  [...body().querySelectorAll('button')].filter((node) => node.textContent?.trim() === label).at(-1)
const press = async (label: string) => {
  const node = button(label)

  assert.ok(node, `no button "${label}"`)
  await act(() => node.click())
  await wait()
}

beforeEach(() => {
  offered = true
  count = 3
  restored = []
  refusal = null
  unread = null
  queryClient.clear()
  dom.document.body.innerHTML = ''
})

async function open(run: (saved: string[]) => Promise<void>, unsaved = false) {
  const node = dom.document.createElement('div')
  const root = createRoot(node as unknown as HTMLElement)
  const saved: string[] = []

  dom.document.body.append(node)
  try {
    await act(() =>
      root.render(
        <InstructionVersions
          teamId="team"
          sessionId="bot"
          unsaved={unsaved}
          onRestored={(text) => saved.push(text)}
        />,
      ),
    )
    await wait()
    await run(saved)
  } finally {
    await act(() => root.unmount())
  }
}

test('an older server shows no way in', async () => {
  offered = false
  await open(async () => {
    assert.equal(button('Versions'), undefined)
  })
})

test('a Bot whose instructions never changed says what will be kept', async () => {
  count = 0
  await open(async () => {
    await press('Versions')
    assert.match(body().textContent, /No earlier versions/)
    assert.equal(button('Restore version'), undefined)
  })
})

test('a version is compared with the current text and comes back after confirming', async () => {
  await open(async (saved) => {
    await press('Versions')
    assert.match(body().textContent, /What changed from version 2 to the current version/)
    assert.match(body().textContent, /Removed lineAsk the deadline\./)
    assert.match(body().textContent, /Added lineBe quick\./)
    const first = [...body().querySelectorAll('ol button')].at(-1) as HTMLButtonElement

    await act(() => first.click())
    await wait()
    await press('Restore version')
    assert.deepEqual(restored, [])
    await press('Restore')
    assert.deepEqual(restored, [
      { teamId: 'team', sessionId: 'bot', revision: 1, expectedRevision: 3 },
    ])
    assert.deepEqual(saved, ['Be kind.'])
    assert.equal(body().querySelector('ol'), null)
  })
})

test('a version that cannot be read leaves the list to pick another', async () => {
  unread = 2
  await open(async () => {
    await press('Versions')
    for (
      let tries = 0;
      tries < 100 && !/Could not load this version/.test(body().textContent);
      tries++
    )
      await wait(100)
    assert.match(body().textContent, /Could not load this version/)
    assert.equal(button('Restore version')?.disabled, true)
    const first = [...body().querySelectorAll('ol button')].at(-1) as HTMLButtonElement

    await act(() => first.click())
    await wait()
    assert.doesNotMatch(body().textContent, /Could not load this version/)
    assert.equal(button('Restore version')?.disabled, false)
  })
}, 15_000)

test('edits not saved yet hold the restore and say why', async () => {
  await open(async () => {
    await press('Versions')
    assert.equal(button('Restore version')?.disabled, true)
    assert.match(body().textContent, /Save or undo your edits before restoring a version\./)
  }, true)
})

test('a change made elsewhere keeps the window open and the editor as it was', async () => {
  refusal = new Error(
    `__ATLAS_API_ERROR__${JSON.stringify({ message: 'changed', code: 'conflict' })}`,
  )
  await open(async (saved) => {
    await press('Versions')
    await press('Restore version')
    await press('Restore')
    assert.deepEqual(saved, [])
    assert.ok(body().querySelector('ol'))
  })
})
