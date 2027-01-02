import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'

import { Window } from 'happy-dom'

import { markWindowAway } from './windowAway.ts'

const dom = new Window()
const before = { window: globalThis.window, document: globalThis.document }
let inFront = true

Object.assign(globalThis, { window: dom, document: dom.document })
dom.document.hasFocus = () => inFront

const away = () => dom.document.documentElement.classList.contains('window-away')
const turn = (front: boolean) => {
  inFront = front
  dom.dispatchEvent(new dom.Event(front ? 'focus' : 'blur'))
}

afterEach(() => Object.assign(globalThis, before))

test('the page knows when the person is in another app, and when they come back', () => {
  const stop = markWindowAway()

  assert.equal(away(), false)
  turn(false)
  assert.equal(away(), true)
  turn(true)
  assert.equal(away(), false)
  stop()
  turn(false)
  assert.equal(away(), false)
})

test('every endless movement of the fruit rests with the window away', () => {
  const css = readFileSync(new URL('./bot-motion.css', import.meta.url), 'utf8')
  const rest = css.slice(css.indexOf('html.window-away'))
  const endless = css
    .split('}')
    .map((rule) => rule.split('{'))
    .filter((rule) => rule.at(-1)!.includes('infinite'))
    .map((rule) => rule.at(-2)!.trim())

  assert.ok(endless.length >= 11)
  assert.match(rest, /animation-play-state: paused/)
  for (const selector of endless) {
    const motion = /\[data-motion='\w+'\]/.exec(selector)?.[0]

    // The arcs of a thought are drawn only while it thinks.
    if (motion) assert.ok(rest.includes(motion), selector)
    else assert.match(selector, /\.mx-thought|\.mx-orchard \.mx-sun/)
  }
  assert.ok(rest.includes('.mx-orchard .mx-sun') && rest.includes('.codex-shimmer-text'))
})
