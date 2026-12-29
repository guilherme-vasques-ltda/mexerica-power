import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { unreadTargets } from './unreadTargets'

test('finds the nearest unread on both sides and ignores visible, filtered, read and hidden rows', () => {
  const win = new Window()
  const list = win.document.createElement('nav')
  const bounds = (top: number, height: number) => () => new win.DOMRect(0, top, 150, height)

  list.getBoundingClientRect = bounds(100, 200)
  function add(top: number, height = 30) {
    const row = win.document.createElement('button')

    row.setAttribute('data-unread-target', '')
    row.getBoundingClientRect = bounds(top, height)
    list.append(row)

    return row
  }
  const far = add(10)
  const above = add(65)

  add(90)
  add(160)
  add(290)
  add(305, 0)
  const below = add(310)
  const next = add(370)
  const targets = () => unreadTargets(list as unknown as HTMLElement)

  expect(targets().above).toBe(above as unknown as HTMLElement)
  expect(targets().below).toBe(below as unknown as HTMLElement)
  above.remove()
  below.removeAttribute('data-unread-target')
  expect(targets().above).toBe(far as unknown as HTMLElement)
  expect(targets().below).toBe(next as unknown as HTMLElement)
  far.remove()
  next.remove()
  expect(targets()).toEqual({})
})
