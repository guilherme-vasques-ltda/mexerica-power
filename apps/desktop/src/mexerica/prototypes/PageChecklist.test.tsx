import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { setStorageAccount } from '../../app/accountStorage'

import type { Reference } from './reference'

const dom = new Window()
const browser: Record<string, unknown> = { window: dom, navigator: dom.navigator }

browser.IS_REACT_ACT_ENVIRONMENT = true
for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const errors: string[] = []

mock.module('../../components/ui/toast', () => ({
  toast: { error: (title: string) => errors.push(title) },
}))

const { createRoot } = await import('react-dom/client')
const { PageChecklist } = await import('./PageChecklist')
const { pageChecklist } = await import('./checklist-preference')
const { checklistItems, checklistKeys, clearPageChecklist, readChecklist } =
  await import('./checklist')
const { sha256 } = await import('./reference')
const { refreshPages } = await import('../pages/refreshPages')
const origin = { teamId: 'team', botId: 'agent', artifactId: 'page', title: 'Page' }
const bytes = (html: string) => new TextEncoder().encode(html)
const item = (id: string, label: string, revision = '1') =>
  `<meta name="mexerica-checklist-item" data-id="${id}" data-revision="${revision}" content="${label}">`

test('parses only explicit declarations and rejects the whole list on ambiguity', async () => {
  const valid = item('dates', 'Verify &amp; compare dates')
  const markup = bytes(`<!doctype html><html><head>${valid}</head><body>
    <input type="checkbox" checked>
    <!-- ${item('comment', 'Comment')} -->
    <script>${JSON.stringify(item('script', 'Script'))}</script>
    <template>${item('nested', 'Nested template')}</template></body></html>`)
  const items = await checklistItems(markup)

  assert.deepEqual(
    items.map((entry) => entry.label),
    ['Verify & compare dates'],
  )
  for (const html of [
    valid + item('dates', 'Check a different date', '2'),
    valid + item('BAD', 'Uppercase'),
    valid + item('other', '   '),
    valid + item('other', 'x'.repeat(161)),
    valid + '<meta name="mexerica-checklist-item" data-id="other" content="Missing revision">',
    Array.from({ length: 51 }, (_, index) => item(`step-${index}`, 'Same label')).join(''),
  ])
    assert.deepEqual(await checklistItems(bytes(html)), [])

  const changedLabel = (await checklistItems(bytes(item('dates', 'Update the dates'))))[0]!
  const changedRevision = (
    await checklistItems(bytes(item('dates', 'Verify &amp; compare dates', '2')))
  )[0]!

  assert.notEqual(items[0]?.identity, changedLabel.identity)
  assert.notEqual(items[0]?.identity, changedRevision.identity)
})

test('private native preview restores saved marks by item and keeps failed changes visibly unsaved', async () => {
  const first = bytes(item('dates', 'Verify the dates') + item('totals', 'Check the totals'))
  const second = bytes(
    item('totals', 'Check the totals', '2') +
      item('dates', 'Verify the dates') +
      item('sources', 'Confirm the sources'),
  )
  const revisions = await Promise.all(
    [first, second].map(async (content, index) => ({
      ...origin,
      version: index + 1,
      fileId: String(index),
      sha256: await sha256(content.buffer),
    })),
  )
  const reads: string[][] = []
  const storage = dom.localStorage
  let allowRead = true
  let allowWrite = true
  let visible = true
  let holdRead = Promise.resolve()

  Object.defineProperties(dom, {
    api: {
      configurable: true,
      value: {
        mexericaBotStorageBytes: async (team: string, agent: string, file: string) => {
          reads.push([team, agent, file])
          await holdRead

          return [first, second][Number(file)]
        },
      },
    },
    localStorage: {
      configurable: true,
      get() {
        if (!allowRead) throw new Error('Browser storage unavailable')

        return storage
      },
    },
  })
  const host = document.createElement('div')
  const root = createRoot(host)

  document.body.append(host)

  async function open(reference: Reference, userId = 'owner') {
    setStorageAccount(`${userId}@server`)
    await act(async () =>
      root.render(
        <PageChecklist
          key={JSON.stringify([reference.version, userId])}
          reference={reference}
          userId={userId}
          current={() => visible}
        />,
      ),
    )
    for (let n = 0; n < 30 && !host.querySelector('button'); n += 1)
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
    const openButton = host.querySelector('button')

    assert.ok(openButton)
    await act(async () => openButton.click())
  }

  function states() {
    return Array.from(host.querySelectorAll('[role="checkbox"]'), (box) =>
      box.getAttribute('aria-checked'),
    )
  }

  async function toggle(index: number) {
    const checkbox = host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[index]

    assert.ok(checkbox)
    await act(async () => checkbox.click())
  }

  try {
    await open(revisions[0]!)
    assert.deepEqual(states(), ['false', 'false'])

    const gate = Promise.withResolvers<void>()
    let refresh: Promise<unknown> | undefined

    holdRead = gate.promise
    await act(async () => {
      refresh = refreshPages()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    assert.deepEqual(
      [...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(
        (box) => box.disabled,
      ),
      [true, true],
    )
    await toggle(0)
    assert.deepEqual(states(), ['false', 'false'])
    await act(async () => {
      gate.resolve()
      await refresh
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    assert.deepEqual(
      [...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(
        (box) => box.disabled,
      ),
      [false, false],
    )

    visible = false
    await toggle(0)
    assert.deepEqual(states(), ['false', 'false'])
    visible = true
    await toggle(0)
    await toggle(1)
    assert.deepEqual(states(), ['true', 'true'])
    assert.equal(host.querySelector('[role="status"]')?.textContent, '2 of 2')

    await act(async () => root.render(null))
    await open(revisions[1]!)
    assert.deepEqual(states(), ['false', 'true', 'false'])
    assert.equal(host.querySelector('[role="status"]')?.textContent, '1 of 3')

    Object.defineProperty(dom, 'localStorage', {
      configurable: true,
      get: () => {
        if (!allowRead) throw new Error('Unavailable')

        return allowWrite
          ? storage
          : {
              getItem: storage.getItem.bind(storage),
              setItem() {
                throw new Error('Quota')
              },
            }
      },
    })
    allowWrite = false
    await toggle(0)
    assert.deepEqual(states(), ['false', 'true', 'false'])
    assert.deepEqual(errors, ['Could not save checklist progress.'])

    allowRead = false
    await act(async () => root.render(null))
    await open(revisions[1]!)
    assert.deepEqual(states(), [])
    assert.ok(host.querySelector('[role="status"]') === null)
    assert.equal(errors.at(-1), 'Could not load checklist progress.')

    allowRead = true
    allowWrite = true
    const retry = [...host.querySelectorAll('button')].find(
      (button) => button.textContent === 'Try again',
    )

    assert.ok(retry)
    await act(async () => retry.click())
    assert.deepEqual(states(), ['false', 'true', 'false'])

    await open(revisions[1]!, 'other-owner')
    assert.deepEqual(states(), ['false', 'false', 'false'])
    await toggle(0)

    await open(revisions[0]!)
    assert.deepEqual(states(), ['true', 'true'])
    const items = await checklistItems(first)

    for (const different of [{ teamId: 'other' }, { botId: 'other' }, { artifactId: 'other' }])
      assert.equal(readChecklist(checklistKeys('owner', { ...origin, ...different }, items)), '00')
    const localKeys = Object.keys(storage)

    assert.ok(localKeys.every((key) => !/Verify the dates|Check the totals|\/objects\//u.test(key)))
    assert.ok(reads.every(([team, agent]) => team === origin.teamId && agent === origin.botId))

    await act(async () => clearPageChecklist('owner', origin))
    assert.deepEqual(states(), ['false', 'false'])
    await open(revisions[1]!, 'other-owner')
    assert.deepEqual(states(), ['true', 'false', 'false'])

    await act(async () => pageChecklist.set(false))
    assert.equal(host.querySelector('button'), null)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    Reflect.deleteProperty(dom, 'localStorage')
    setStorageAccount(null)
    await dom.happyDOM.close()
  }
})
