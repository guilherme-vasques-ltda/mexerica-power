// The busy time's title has its own words: in Japanese the Agent's "Busy" would read "working".
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'

const dom = new Window({ url: 'https://mexerica.local' })

dom.localStorage.setItem('nuphos.locale', 'ja')
Object.assign(globalThis, { window: dom, localStorage: dom.localStorage })

const { eventName } = await import('./calendarData')

test('a busy time is titled as a booked slot, not as a working Agent', () => {
  const row = { google: { title: '', busyOnly: true } } as Parameters<typeof eventName>[0]

  assert.equal(eventName(row), '予定あり')
})
