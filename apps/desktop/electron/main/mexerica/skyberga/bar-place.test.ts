// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { createBarPlace, notchOf, placeBar } from './bar-place.ts'
import { createBarSpots } from './bar-spots.ts'

import type { BarScreen, BarSpot } from './bar-place.ts'

const screen = (
  x: number,
  width: number,
  height: number,
  internal = false,
  menu = 25,
): BarScreen => ({
  bounds: { x, y: 0, width, height },
  workArea: { x, y: menu, width, height: height - menu },
  internal,
  label: internal ? '' : 'Studio',
})
const laptop = screen(0, 1512, 982, true, 38)
const monitor = screen(1512, 1920, 1080)

function rig(screens = [laptop, monitor]) {
  const saved = new Map<string, BarSpot>()
  const state = { screens, cursor: { x: 100, y: 100 }, bounds: { x: 0, y: 0, width: 1, height: 1 } }
  const place = createBarPlace(
    {
      getBounds: () => state.bounds,
      setBounds: (next) => {
        state.bounds = next
      },
    },
    {
      screens: () => state.screens,
      cursor: () => state.cursor,
      platform: 'darwin',
      spots: {
        get: (key) => saved.get(key) ?? null,
        set: (key, spot) => {
          if (spot) saved.set(key, spot)
          else saved.delete(key)
        },
      },
    },
  )
  const drag = (from: [number, number], to: [number, number]) => {
    state.cursor = { x: from[0], y: from[1] }
    place.move('start')
    state.cursor = { x: to[0], y: to[1] }
    place.move('move')
    place.move('end')
  }

  return { place, state, saved, drag }
}

test('the camera housing is found on the Mac panels that have one, and only there', () => {
  for (const [width, height] of [
    [1512, 982],
    [1728, 1117],
    [1470, 956],
    [1800, 1169],
  ] as const) {
    const notch = notchOf(screen(0, width, height, true), 'darwin')

    assert.ok(notch && notch.height >= 30 && notch.height <= 46, String(width))
  }
  assert.equal(notchOf(screen(0, 1440, 900, true), 'darwin'), null)
  assert.equal(notchOf(screen(0, 1512, 945, true), 'darwin'), null)
  assert.equal(notchOf(screen(0, 1512, 982), 'darwin'), null)
  assert.equal(notchOf(screen(0, 1512, 982, true), 'win32'), null)
})

test('the bar hangs from the top centre and stays there as it grows and shrinks', () => {
  const { place, state } = rig()

  place.resize({ width: 440, height: 56 })
  assert.deepEqual(state.bounds, { x: 536, y: 0, width: 440, height: 56 })
  place.resize({ width: 160, height: 40 })
  assert.deepEqual(state.bounds, { x: 676, y: 0, width: 160, height: 40 })
  assert.equal(place.resize({ width: 160, height: 40 }), false)
  assert.equal(placeBar({ width: 160, height: 40 }, monitor, null, 'win32').y, 25)
  assert.ok(place.frame().notch)
})

test('it goes to the monitor where the work is', () => {
  const { place, state } = rig()

  place.resize({ width: 440, height: 56 })
  assert.equal(place.follow({ x: 1600, y: 100, width: 800, height: 600 }), true)
  assert.deepEqual(state.bounds, { x: 2252, y: 0, width: 440, height: 56 })
  assert.equal(place.frame().notch, null)
  assert.equal(place.follow({ x: 9000, y: 9000, width: 10, height: 10 }), false)
})

test('it leaves the point of a click it covers, and comes back after it', () => {
  const { place, state, drag } = rig()
  const home = { x: 536, y: 0, width: 440, height: 56 }
  const clearAt = (x: number, y: number) =>
    !(
      x >= state.bounds.x &&
      x < state.bounds.x + state.bounds.width &&
      y >= state.bounds.y &&
      y < state.bounds.y + state.bounds.height
    )

  place.resize({ width: 440, height: 56 })
  assert.equal(place.follow({ x: 100, y: 300, width: 40, height: 40 }), false)
  assert.equal(place.follow({ x: 700, y: 40, width: 20, height: 10 }), true)
  assert.ok(clearAt(710, 45))
  assert.deepEqual(place.frame(), { notch: null, home: false })
  // It may grow meanwhile, as for a question.
  place.resize({ width: 600, height: 300 })
  assert.ok(clearAt(710, 45))
  place.resize({ width: 440, height: 56 })
  assert.equal(place.follow(null), true)
  assert.deepEqual(state.bounds, home)
  assert.equal(place.follow(null), false)
  drag([600, 20], [364, 520])
  const dragged = { ...state.bounds }

  place.follow({ x: 500, y: 520, width: 20, height: 10 })
  assert.ok(clearAt(510, 525))
  place.follow({ x: 100, y: 300, width: 40, height: 40 })
  assert.deepEqual(state.bounds, dragged)
})

test('it covers neither end of a drag', () => {
  const { place, state } = rig([screen(0, 1024, 768)])
  const covers = (x: number, y: number) =>
    x >= state.bounds.x &&
    x < state.bounds.x + state.bounds.width &&
    y >= state.bounds.y &&
    y < state.bounds.y + state.bounds.height
  const from = { x: 657, y: 128, width: 20, height: 20 }

  place.resize({ width: 440, height: 330 })
  place.follow(from)
  place.dropsAt({ x: 433, y: 128, width: 20, height: 20 })
  assert.ok(!covers(667, 138) && !covers(443, 138))
  // The target is told again right before the click.
  place.follow(from)
  assert.ok(!covers(667, 138) && !covers(443, 138))
  place.follow(null)
  assert.equal(state.bounds.x, 292)
})

test('a dragged bar keeps its place on each monitor, and a double click sends it home', () => {
  const { place, state, drag } = rig()

  place.resize({ width: 440, height: 56 })
  drag([600, 20], [364, 520])
  const left = { ...state.bounds }

  assert.deepEqual(left, { x: 300, y: 500, width: 440, height: 56 })
  assert.deepEqual(place.frame(), { notch: null, home: false })
  place.follow({ x: 1600, y: 100, width: 800, height: 600 })
  assert.equal(state.bounds.y, 0)
  place.follow({ x: 100, y: 100, width: 800, height: 600 })
  assert.deepEqual(state.bounds, left)
  place.move('home')
  assert.deepEqual(state.bounds, { x: 536, y: 0, width: 440, height: 56 })
})

test('letting go near the top centre is the same as sending it home', () => {
  const { place, state, saved, drag } = rig()

  place.resize({ width: 440, height: 56 })
  drag([600, 20], [612, 34])
  assert.equal(saved.size, 0)
  assert.deepEqual(state.bounds, { x: 536, y: 0, width: 440, height: 56 })
})

test('dropped past an edge it comes back whole, and new sizes wait for the drag to end', () => {
  const { place, state, drag } = rig([laptop])

  place.resize({ width: 440, height: 56 })
  drag([600, 20], [1500, 975])
  assert.ok(state.bounds.x + 440 <= 1512 && state.bounds.y + 56 <= 982)
  place.move('start')
  assert.equal(place.resize({ width: 160, height: 40 }), false)
  place.move('end')
  assert.equal(state.bounds.width, 160)
})

test('when its monitor goes away the bar comes back to one that is there', () => {
  const { place, state } = rig()

  place.resize({ width: 440, height: 56 })
  place.follow({ x: 1600, y: 100, width: 800, height: 600 })
  state.screens = [laptop]
  assert.equal(place.refresh(), true)
  assert.deepEqual(state.bounds, { x: 536, y: 0, width: 440, height: 56 })
})

test('the places outlive the app, and a broken file is no place', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'skyberga-bar-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  createBarSpots(dir).set('a', { x: 0.25, y: 0.5 })
  assert.deepEqual(createBarSpots(dir).get('a'), { x: 0.25, y: 0.5 })
  createBarSpots(dir).set('a', null)
  assert.equal(createBarSpots(dir).get('a'), null)
  writeFileSync(join(dir, 'skyberga-bar.json'), '{"a":{"x":9,"y":0},"b":')
  assert.equal(createBarSpots(dir).get('a'), null)
})
