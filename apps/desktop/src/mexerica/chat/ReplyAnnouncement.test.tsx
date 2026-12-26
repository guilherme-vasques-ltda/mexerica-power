import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { t } from '../../i18n'

import { ReplyAnnouncement } from './ReplyAnnouncement'

const dom = new Window()

Object.assign(globalThis, { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true })

const host = document.createElement('div')
const root = createRoot(host)

afterEach(() => act(() => root.render(null)))

test('two visible replies finish separately without announcing history or partial text', () => {
  function update(first: boolean, second: boolean, topic = 'Garden') {
    act(() =>
      root.render(
        <>
          <ReplyAnnouncement key={topic} name={topic} running={first} reply="flowers" />
          <ReplyAnnouncement name="Berga" running={second} reply="herbs" />
        </>,
      ),
    )

    return Array.from(host.querySelectorAll('[role=status]'), (el) => el.textContent)
  }

  const finished = t('Reply finished')

  assert.deepEqual(update(false, false), ['', ''])
  assert.deepEqual(update(true, true), ['', ''])
  assert.deepEqual(update(false, true), [`Garden: ${finished}`, ''])
  assert.deepEqual(update(false, false, 'Other'), ['', `Berga: ${finished}`])
})

test('channel posts announce new replies only and interrupted turns stay quiet', () => {
  function update(reply?: string, running?: boolean) {
    act(() => root.render(<ReplyAnnouncement name="Garden" reply={reply} running={running} />))

    return host.textContent
  }

  assert.equal(update('old'), '')
  assert.equal(update('new'), `Garden: ${t('Reply finished')}`)
  assert.equal(update(undefined, true), '')
  assert.equal(update(undefined, false), '')
  assert.equal(update('loaded', false), '')
})
