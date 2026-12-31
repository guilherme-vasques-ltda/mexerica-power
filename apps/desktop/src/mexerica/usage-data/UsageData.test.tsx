import { afterEach, beforeEach, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { Window } from 'happy-dom'

import type { UsageDataState } from '../../../shared/mexerica/usage-data'
import type { Root } from 'react-dom/client'

const dom = new Window({ url: 'https://app.example.test/' })

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
})

const { USAGE_EVENTS, USAGE_WITH_EVERY_EVENT } = await import('../../../shared/mexerica/usage-data')
const { UsageDataQuestion } = await import('./UsageDataQuestion')
const { alongWords, eventWords } = await import('./words')
const { UsageDataSetting } = await import('./UsageDataSetting')
const { englishText } = await import('../../i18n/languages')
const { loadAllLocalesForTest } = await import('../../i18n/loadAllLocalesForTest')

type Said = { says: string; values?: Record<string, string> }

let root: Root
let state: UsageDataState
let time: boolean
let saves: boolean[]

const text = () => document.body.textContent ?? ''
const click = (label: string) =>
  act(async () => {
    const found = [...document.querySelectorAll('button')].find((b) => b.textContent === label)

    if (!found) throw new Error(`no button ${label}`)
    found.click()
    await Promise.resolve()
  })
const focus = () =>
  act(async () => {
    window.dispatchEvent(new Event('focus'))
    await Promise.resolve()
  })

beforeEach(() => {
  state = { available: true, send: false, host: 'usage.example.test' }
  time = true
  saves = []
  document.hasFocus = () => true
  Object.assign(window, {
    api: {
      usageDataState: () => Promise.resolve(state),
      usageDataAsk: () => {
        const answer = time

        time = false

        return Promise.resolve(answer)
      },
      usageDataSet: (send: boolean) => {
        saves.push(send)
        state = { ...state, send }

        return Promise.resolve(state)
      },
    },
  })
  const container = document.createElement('div')

  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
})

test('Not now closes the question and turns nothing on', async () => {
  await act(async () => root.render(<UsageDataQuestion active />))
  expect(text()).toBe('')
  await focus()
  expect(text()).toContain('Will you help me make Mexerica better?')
  await click('Not now')
  await focus()
  expect(text()).toBe('')
  expect(saves).toEqual([])
})

test('Turn on saves a yes', async () => {
  await act(async () => root.render(<UsageDataQuestion active />))
  await focus()
  await click('I want to help')
  expect(saves).toEqual([true])
  expect(text()).toBe('')
})

test('the question waits while a dialog is open', async () => {
  const dialog = document.createElement('div')

  dialog.setAttribute('role', 'dialog')
  document.body.append(dialog)
  await act(async () => root.render(<UsageDataQuestion active />))
  await focus()
  expect(time).toBe(true)
  dialog.remove()
  await focus()
  expect(text()).toContain('Will you help me make Mexerica better?')
})

test('the list names every event, field and code in words, and the codes on request', async () => {
  await act(async () => root.render(<UsageDataSetting />))
  await click('See everything that is sent')
  const words = eventWords()

  for (const [name, fields] of Object.entries(USAGE_EVENTS)) {
    const { says, fields: named } = words[name as keyof typeof words]

    expect(text()).toContain(says)
    expect(Object.keys(named)).toEqual(Object.keys(fields))
    for (const [key, field] of Object.entries(fields)) {
      const said = (named as Record<string, Said>)[key]

      expect(text()).toContain(said.says)
      if (!('values' in field)) continue
      expect(Object.keys(said.values ?? {}).toSorted()).toEqual(
        [...field.values, 'other'].toSorted(),
      )
      for (const word of Object.values(said.values ?? {})) expect(text()).toContain(word)
      expect(text()).not.toContain(field.values.join(', '))
    }
  }
  for (const key of USAGE_WITH_EVERY_EVENT) expect(text()).toContain(alongWords()[key])
  expect(text()).toContain('usage.example.test')

  await click('See technical names')
  for (const [name, fields] of Object.entries(USAGE_EVENTS)) {
    expect(text()).toContain(name)
    for (const [key, field] of Object.entries(fields))
      expect(text()).toContain('values' in field ? `${key}: ${field.values.join(', ')}` : key)
  }
})

test('every word of the list exists in every language', () => {
  const words = Object.values(eventWords()).flatMap(({ says, fields }) => [
    says,
    ...Object.values(fields as Record<string, Said>).flatMap((field) => [
      field.says,
      ...Object.values(field.values ?? {}),
    ]),
  ])

  for (const [language, messages] of Object.entries(loadAllLocalesForTest())) {
    const translated = new Set(Object.keys(messages).map(englishText))
    const missing = [...words, ...Object.values(alongWords())].filter((w) => !translated.has(w))

    expect({ language, missing }).toEqual({ language, missing: [] })
  }
})

test('without a server to send to there is no setting', async () => {
  state = { available: false, send: false, host: '' }
  await act(async () => root.render(<UsageDataSetting />))
  expect(text()).toBe('')
})
