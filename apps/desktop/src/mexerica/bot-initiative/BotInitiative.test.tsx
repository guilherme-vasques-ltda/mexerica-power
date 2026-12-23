// A Bot that may write first (MEP-1769): the switch, the hours, the test and the line in the chat.
import assert from 'node:assert/strict'

import { afterEach, beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BotInitiativeRequest } from '../../../shared/mexerica/bot-initiative'
import type { ReactNode } from 'react'
import type { Root } from 'react-dom/client'

const BOT = 'bot-1'
const off = {
  supported: true,
  available: true,
  deletionPending: false,
  enabled: false,
  quietStart: 1320,
  quietEnd: 480,
  timeZone: null as string | null,
  turnedOffAt: null as string | null,
  limits: { perBot: 4, perPerson: 6, asksPerBot: 4, ignored: 3 },
  decisions: [] as object[],
}
let served: object = off
let asked: BotInitiativeRequest[] = []
let reply: (request: BotInitiativeRequest) => Promise<unknown>
const dom = new Window()

Object.assign(dom, {
  SyntaxError,
  api: new Proxy(
    {
      apiUrlSync: () => 'https://initiative.example.test',
      mexericaBotInitiative: (request: BotInitiativeRequest) => {
        if (request.type === 'read') return Promise.resolve(served)
        asked.push(request)

        return reply(request)
      },
    },
    { get: (api, name) => Reflect.get(api, name) ?? (() => new Promise(() => {})) },
  ),
})
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  getComputedStyle: dom.getComputedStyle.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})
dom.localStorage.setItem('nuphos.locale', 'en')

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { BotInitiativeSection } = await import('./BotInitiativeSection')
const { WhyThisMessage } = await import('./WhyThisMessage')

let root: Root
const box = document.createElement('div')

document.body.append(box)

const wait = () => new Promise((resolve) => setTimeout(resolve, 10))
const show = async (screen: ReactNode) => {
  await act(async () => root.render(screen))
  await act(wait)
}
const section = (owned = true) => createElement(BotInitiativeSection, { bot: BOT, owned })
const button = (text: string) =>
  [...box.querySelectorAll('button')].find((one) => one.textContent === text)
const press = (control: HTMLElement | null | undefined) =>
  act(async () => {
    assert.ok(control)
    control.focus()
    control.click()
    await wait()
  })
const toggle = () => box.querySelector<HTMLElement>('[role=switch]')

beforeEach(() => {
  asked = []
  served = off
  reply = () => Promise.resolve({ ...off, enabled: true })
  root = createRoot(box)
})
afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
})

test('it starts off, and turning it on sends the zone of this computer and keeps the focus', async () => {
  await show(section())
  assert.equal(toggle()?.getAttribute('aria-checked'), 'false')
  assert.match(box.textContent ?? '', /Up to 4 messages a day, and 6 a day/)
  assert.equal(button('Test'), undefined)
  await press(toggle())

  assert.equal(asked.length, 1)
  const [sent] = asked

  assert.ok(sent?.type === 'set')
  assert.equal(sent.change.enabled, true)
  assert.ok(sent.change.timeZone)
  assert.equal(toggle()?.getAttribute('aria-checked'), 'true')
  assert.ok(document.activeElement === toggle())
  assert.ok(button('Test'))
  assert.match(box.textContent ?? '', /Quiet hours/)
})

test('a failure to save leaves the switch as it was', async () => {
  reply = () => Promise.reject(new Error('offline'))
  await show(section())
  await press(toggle())

  assert.equal(toggle()?.getAttribute('aria-checked'), 'false')
})

test('nothing is shown on an older server or for a Bot of someone else', async () => {
  served = { supported: false }
  await show(section())
  assert.equal(box.textContent, '')
  served = off
  await show(section(false))
  assert.equal(box.textContent, '')
})

test('a Bot without a private chat cannot be turned on, and one that gave up says so', async () => {
  served = { ...off, available: false }
  await show(section())
  assert.match(box.textContent ?? '', /private chat with you alone/)
  await press(toggle())
  assert.equal(asked.length, 0)

  await act(async () => root.unmount())
  queryClient.clear()
  root = createRoot(box)
  served = { ...off, turnedOffAt: '2026-12-23T18:00:00Z' }
  await show(section())
  assert.match(box.textContent ?? '', /Turned off after 3 messages/)
})

test('while the account is being deleted it says so, and can only be turned off', async () => {
  served = { ...off, available: false, deletionPending: true, enabled: true }
  reply = () => Promise.resolve({ ...off, available: false, deletionPending: true })
  await show(section())
  assert.match(box.textContent ?? '', /Your account is being deleted/)
  assert.doesNotMatch(box.textContent ?? '', /private chat with you alone|Quiet hours/)
  await press(toggle())
  assert.ok(asked[0]?.type === 'set')
  assert.equal(asked[0].change.enabled, false)
  await press(toggle())
  assert.equal(asked.length, 1)
})

test('the test shows the words without sending, and the latest decisions say why', async () => {
  served = {
    ...off,
    enabled: true,
    decisions: [{ at: '2026-12-23T18:00:00Z', result: 'quiet', reason: 'It can wait.' }],
  }
  reply = () => Promise.resolve({ result: 'speak', reason: 'Stopped.', message: 'Your answer?' })
  await show(section())
  assert.match(box.textContent ?? '', /Stayed quiet.*It can wait\./)
  await press(button('Test'))

  assert.deepEqual(asked, [{ type: 'test', botId: BOT }])
  assert.match(
    box.querySelector('[role=status]')?.textContent ?? '',
    /It would write:Your answer\?/,
  )
})

test('a message the Bot started says why and stops the next ones; any other says nothing', async () => {
  const metadata = {
    version: 1 as const,
    sender: { type: 'agent' as const, id: BOT, displayName: 'Lia' },
    source: 'agent.thread' as const,
    sentAt: '2026-12-23T18:00:00Z',
  }

  await show(createElement(WhyThisMessage, { metadata }))
  assert.equal(box.textContent, '')
  await show(
    createElement(WhyThisMessage, {
      metadata: { ...metadata, initiative: { reason: 'Stopped.' } },
    }),
  )
  const why = button('Why did I get this?')

  assert.equal(why?.getAttribute('aria-expanded'), 'false')
  await press(why)
  assert.match(box.textContent ?? '', /Lia started this conversation.*Stopped\./)
  await press(button('Stop starting conversations'))
  assert.ok(asked[0]?.type === 'set')
  assert.equal(asked[0].change.enabled, false)
  assert.match(box.querySelector('[role=status]')?.textContent ?? '', /Turned off/)
})
