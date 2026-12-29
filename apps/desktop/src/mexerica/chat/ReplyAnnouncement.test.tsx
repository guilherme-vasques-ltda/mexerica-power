import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { t } from '../../i18n'

import { ReplyAnnouncement } from './ReplyAnnouncement'
import { STOP_NOTICE_INTERVAL } from './stopAnnouncement'

import type { StopAnnouncement } from './stopAnnouncement'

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

test('Stop has a request and one outcome with or without partial text, and keeps focus in place', async () => {
  document.body.append(host)
  const editor = document.createElement('input')

  document.body.append(editor)
  editor.focus()
  try {
    const update = (stop?: StopAnnouncement, reply?: string, running = true) => {
      act(() => root.render(<ReplyAnnouncement name="Garden" {...{ stop, reply, running }} />))

      return host.textContent
    }

    assert.equal(update(), '')
    assert.equal(update({ id: 1 }), `Garden: ${t('Stop requested')}`)
    assert.equal(update({ id: 1 }, undefined, false), `Garden: ${t('Stop requested')}`)
    update({ id: 1, outcome: 'stopped' }, undefined, false)
    await new Promise((resolve) => setTimeout(resolve, STOP_NOTICE_INTERVAL))
    assert.equal(host.textContent, `Garden: ${t('Stopped by you')}`)

    assert.equal(update(), '')
    assert.equal(update({ id: 2 }, 'partial'), `Garden: ${t('Stop requested')}`)
    update({ id: 2, outcome: 'unconfirmed' }, 'partial', false)
    await new Promise((resolve) => setTimeout(resolve, STOP_NOTICE_INTERVAL))
    assert.equal(host.textContent, `Garden: ${t('Could not confirm that the agent stopped.')}`)
    assert.equal(document.activeElement, editor)
    assert.equal(
      update({ id: 2, outcome: 'stopped' }, 'partial', false),
      `Garden: ${t('Could not confirm that the agent stopped.')}`,
    )
  } finally {
    editor.remove()
    host.remove()
  }
})

test('switching conversations drops a pending announcement and opening a previous attempt is quiet', async () => {
  const update = (name: string, stop?: StopAnnouncement) => {
    act(() => root.render(<ReplyAnnouncement key={name} name={name} stop={stop} />))

    return host.textContent
  }

  assert.equal(update('Garden'), '')
  assert.equal(update('Garden', { id: 3 }), `Garden: ${t('Stop requested')}`)
  update('Garden', { id: 3, outcome: 'stopped' })
  assert.equal(update('Other'), '')
  assert.equal(update('Garden', { id: 3, outcome: 'stopped' }), '')
  await new Promise((resolve) => setTimeout(resolve, STOP_NOTICE_INTERVAL))
  assert.equal(host.textContent, '')
})

test('a failed Stop request still lets the same reply finish, even if it finishes first', () => {
  function update(name: string, running: boolean, stop?: StopAnnouncement) {
    act(() =>
      root.render(
        <ReplyAnnouncement key={name} name={name} running={running} reply="thanks" stop={stop} />,
      ),
    )

    return host.textContent
  }

  const pending = { id: 1 }
  const failed = { id: 1, outcome: 'send-failed' } as const

  assert.equal(update('Garden', true), '')
  assert.equal(update('Garden', true, pending), `Garden: ${t('Stop requested')}`)
  assert.equal(update('Garden', true, failed), `Garden: ${t('Stop requested')}`)
  assert.equal(update('Garden', false, failed), `Garden: ${t('Reply finished')}`)

  assert.equal(update('Herbs', true), '')
  assert.equal(update('Herbs', true, pending), `Herbs: ${t('Stop requested')}`)
  assert.equal(update('Herbs', false, pending), `Herbs: ${t('Stop requested')}`)
  assert.equal(update('Herbs', false, failed), `Herbs: ${t('Reply finished')}`)
})

test('a local-only stop never announces that the reply finished', () => {
  act(() => root.render(<ReplyAnnouncement name="Garden" running reply="partial" />))
  act(() =>
    root.render(<ReplyAnnouncement name="Garden" running reply="partial" stop={{ id: 1 }} />),
  )
  act(() =>
    root.render(
      <ReplyAnnouncement
        name="Garden"
        running={false}
        reply="partial"
        stop={{ id: 1, outcome: 'stopped-locally' }}
      />,
    ),
  )

  assert.equal(host.textContent, `Garden: ${t('Stop requested')}`)
})
