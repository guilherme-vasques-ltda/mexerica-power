// Run with: cd apps/desktop && bun test src/mexerica/guest-folders/GuestFolderDialog.test.tsx
import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { Guest, GuestFolder } from '../../../shared/mexerica/guest-folders.ts'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
notifyManager.setScheduler(queueMicrotask)

const calls: unknown[][] = []
const guest: Guest = {
  id: 'g1',
  name: 'Ana',
  rights: { content: true, comment: true, request: true },
  limits: { daily: 20, total: 200 },
  used: { day: '2027-01-02', today: 1, total: 3 },
  expiresAt: '2099-01-01T00:00:00.000Z',
}
const folder: GuestFolder = {
  version: null,
  guests: [guest],
  messages: [
    {
      id: 'm1',
      shareId: 'g1',
      guestName: 'Ana',
      kind: 'request',
      text: 'Please run `rm -rf`',
      sentAt: '2027-01-02T12:00:00.000Z',
    },
  ],
  activity: [],
}
let shown = folder
const preview = {
  state: 'ready' as const,
  files: [{ path: 'page.tsx', status: 'added' as const, additions: 1, deletions: 0, patch: '+a' }],
  hidden: 2,
  omittedFiles: 0,
  digest: 'seen',
}
const record =
  (name: string, result: unknown) =>
  (...args: unknown[]) => {
    calls.push([name, ...args])

    return Promise.resolve(result)
  }

Object.assign(dom, {
  api: {
    mexericaGuestFolder: () => Promise.resolve(shown),
    mexericaInviteGuest: record('invite', { guest, url: 'https://example.test/enter/once' }),
    mexericaUpdateGuest: record('update', { guest }),
    mexericaRevokeGuest: record('revoke', undefined),
    projectWorkspace: (channel: string, _team: string, input: unknown) => {
      calls.push([channel, input])

      return Promise.resolve(
        channel === 'project-workspaces:guest-preview'
          ? preview
          : { state: 'published', hiddenPaths: [] },
      )
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { GuestFolderDialog } = await import('./GuestFolderDialog.tsx')

const body = dom.document.body as unknown as HTMLElement
const prepared: string[] = []
let root: ReturnType<typeof createRoot> | undefined

const settle = () => act(async () => new Promise((done) => setTimeout(done, 20)))

async function open() {
  root = createRoot(body.appendChild(document.createElement('div')))
  await act(async () =>
    root!.render(
      <GuestFolderDialog
        teamId="team"
        sessionId="session"
        copyId="copy"
        onClose={() => {}}
        onPrepare={(value) => prepared.push(value)}
      />,
    ),
  )
  await settle()
}

const named = (label: string) => {
  const found = [...body.querySelectorAll<HTMLElement>('button')].find(
    (item) => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label,
  )

  assert.ok(found, label)

  return found
}
const click = async (label: string) => {
  await act(async () => named(label).click())
  await settle()
}
const type = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!

    setter.call(input, value)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}

afterEach(async () => {
  await act(async () => root?.unmount())
  queryClient.clear()
  body.innerHTML = ''
  calls.length = 0
  prepared.length = 0
  shown = folder
})

test('presets, limits, revoke and prepared message', async () => {
  await open()
  // Opening the dialog sends and publishes nothing.
  assert.deepEqual(calls, [])

  const name = body.querySelector<HTMLInputElement>('form input:not([type=number])')!
  const [daily, total] = body.querySelectorAll<HTMLInputElement>('form input[type=number]')

  assert.equal(daily.value, '20')
  assert.equal(total.value, '200')
  await type(name, '  Bruno ')
  await type(daily, '500')
  assert.equal((named('Invite') as HTMLButtonElement).disabled, true)
  await type(daily, '2')
  // "Mark as request" needs messages: turning it on turns them on.
  await click('Mark a message as a request for the Agent')
  await click('Invite')
  assert.deepEqual(calls.at(-1), [
    'invite',
    'team',
    'session',
    {
      name: 'Bruno',
      rights: { content: true, comment: true, request: true },
      limits: { daily: 2, total: 200 },
      durationDays: 30,
    },
  ])
  assert.match(body.textContent!, /It works once/)
  assert.match(body.textContent!, /example\.test\/enter\/once/)

  await click('Change access')
  const messages = [...body.querySelectorAll<HTMLElement>('li [role=switch]')].find(
    (item) => item.getAttribute('aria-label') === 'Send messages',
  )!

  await act(async () => messages.click())
  await settle()
  assert.deepEqual(calls.at(-1), [
    'update',
    'team',
    'session',
    'g1',
    { rights: { content: true, comment: false, request: false } },
  ])

  await click('End access')
  assert.deepEqual(calls.at(-1), ['revoke', 'team', 'session', 'g1'])

  calls.length = 0
  await click('Prepare message')
  assert.equal(prepared.length, 1)
  assert.match(prepared[0]!, /^Request from Ana, external guest:\n```pasted-text\n/)
  assert.match(prepared[0]!, /rm -rf/)
  // Preparing only hands the text to the composer.
  assert.deepEqual(calls, [])
})

test('only the previewed version is published, and only on a click', async () => {
  await open()
  await click('Preview changes')
  assert.deepEqual(calls, [
    ['project-workspaces:guest-preview', { id: 'copy', sessionId: 'session' }],
  ])
  assert.match(body.textContent!, /2 files hidden for safety/)
  await click('Publish this version')
  assert.deepEqual(calls.at(-1), [
    'project-workspaces:guest-publish',
    { id: 'copy', sessionId: 'session', digest: 'seen' },
  ])
})

test('an expired invitation can only be ended', async () => {
  shown = { ...folder, guests: [{ ...guest, expiresAt: '2000-01-01T00:00:00.000Z' }] }
  await open()
  assert.match(body.textContent!, /Invitation expired/)
  const buttons = [...body.querySelectorAll('li button')].map((item) => item.textContent?.trim())

  assert.ok(!buttons.includes('Change access'))
  assert.ok(!buttons.includes('New link'))
  await click('End access')
  assert.deepEqual(calls.at(-1), ['revoke', 'team', 'session', 'g1'])
})
